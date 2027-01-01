// SPDX-License-Identifier: Apache-2.0
// One video frame as data (docs/spec/editors.md, Video and animated GIF export).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import {
  createDocument,
  createLine,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { samplePage } from '../../animation/sample'
import { buildTimeline } from '../../animation/timeline'
import { documentSeed } from '../../animation/random'
import { frameTime, frameCount, planVideo } from './plan'
import { splitLayers } from './split'
import { planTints, tinted, tintFrame } from './tint'
import { drawFrame, type Ctx2D, type DrawnPage } from './draw'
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

  it('a turned target is as wide and high as `wh` says along its own sides', () => {
    // a box of 200 × 100 turned a quarter about its centre (200, 150)
    const own = mul(mul(translate(200, 150), rotation(90)), translate(-100, -50))
    const g: TargetGeom = { ...geom(100, 100, 200, 100), box: own }
    // half its width is half its height on the page
    close(apply(motionMatrix({ wh: [0.5, 1] }, g), 200, 50), [200, 100])
    close(apply(motionMatrix({ wh: [0.5, 1] }, g), 250, 150), [250, 150])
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
    // both pictures lie in a, which fades them as one
    expect(ops.map((o) => o.alpha)).toEqual([1, 1, 0.5])
    expect(ops.slice(1).map((o) => o.groups!.map((g) => [g.key, g.alpha]))).toEqual([
      [['a', 0.5]],
      [['a', 0.5]],
    ])
    // alone in it, a picture takes both
    const alone = { ...meta, layers: [meta.layers[2]!] }
    expect(pageOps(alone, states)[0]).toMatchObject({ alpha: 0.25 })
    expect(pageOps(alone, states)[0]!.groups).toBeUndefined()
    close(apply(ops[2]!.matrix, 0, 0), [10, 20])
    states.get('a')!.visible = false
    expect(pageOps(meta, states).map((o) => o.layer)).toEqual([0])
  })

  it("a pixel asset's frame group draws at its rest opacity, or at its steps' own", () => {
    // captured at full opacity (layers.ts): hidden at rest (not drawn), shown when a hold key says so
    const frames: PageMeta = {
      ...meta,
      targets: { a: { ...geom(0, 0, 100, 100), rest: 0 }, b: geom(10, 10, 50, 50) },
    }
    const alpha = (states: Map<string, { visible: boolean; base: number; opacity?: number }>) =>
      pageOps(frames, states).find((o) => o.layer === 1)?.alpha ?? 0
    expect(alpha(new Map())).toBe(0)
    expect(alpha(new Map([['a', { visible: true, base: 1 }]]))).toBe(0)
    expect(alpha(new Map([['a', { visible: true, base: 1, opacity: 1 }]]))).toBe(1)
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

  it('a count up draws its glyphs at the number the sampler counts', () => {
    const want = samplePage(pages[1]!, 800, {
      width: 1920,
      height: 1080,
      seed: documentSeed(doc),
    }).get('count')!.text
    expect(want).toBeDefined()
    expect(want).not.toBe('1,250 users')
    // its layer is drawn from its glyphs (glyphs.ts) while it counts, at the page's time
    const p = plan.pages[1]!
    const { meta } = splitLayers(pages[1]!, 1920, 1080, p.timeline, p.clicks)
    const layer = meta.layers.findIndex((l) => l.chain.at(-1) === 'count')
    const op = frameScene(plan, p.start + 800, (i) => (i === 1 ? { meta } : input(i)))
      .at(-1)!
      .ops.find((o) => o.layer === layer)
    expect(op?.glyphs).toBe(800)
  })
})

describe('a wipe on a group (docs/spec/motion.md, 2.1)', () => {
  /** a lower third: an edge, a plate and a name wiping in, the group wiping out after them */
  function lowerThird(group: Partial<ElementAnimation>) {
    const edge = createShape({
      id: 'edge',
      x: 0,
      y: 0,
      width: 12,
      height: 200,
      animation: fx({ effect: 'wipe', duration: 250, params: { from: 'bottom' } }),
    })
    const plate = createShape({
      id: 'plate',
      x: 12,
      y: 0,
      width: 1100,
      height: 200,
      animation: fx({ effect: 'wipe', duration: 450, delay: 80, order: 1 }),
    })
    const name = createText({
      id: 'name',
      x: 52,
      y: 26,
      width: 1020,
      height: 84,
      text: 'Living room',
      animation: fx({ effect: 'wipe', duration: 450, delay: 150, order: 2 }),
    })
    const third = {
      id: 'third',
      type: 'group',
      x: 96,
      y: 784,
      width: 1112,
      height: 200,
      rotation: 0,
      opacity: 1,
      children: [edge, plate, name],
      animation: fx({ order: 5, ...group }),
    } as never
    const pages: Page[] = [{ ...createPage(), elements: [third] }]
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
      pages,
    }
    const plan = planVideo(doc, { pages: [0], perPage: 6000 })
    const p = plan.pages[0]!
    const meta = splitLayers(pages[0]!, 1920, 1080, p.timeline, p.clicks, true).meta
    const input = { meta }
    const children = meta.layers.flatMap((l, i) => (l.chain[0] === 'third' ? [i] : []))
    expect(children).toHaveLength(3)
    const ops = (t: number) =>
      frameScene(plan, t, () => input)[0]!.ops.filter((o) => children.includes(o.layer))
    return { ops }
  }
  const sides = ['left', 'right', 'top', 'bottom'] as const

  it.each(sides)('after a wipe out to the %s nothing of the group is drawn', (to) => {
    // the children are in by 680 ms (each delay from the step before); the group leaves
    // from 2230 to 2730 ms
    const { ops } = lowerThird({ effect: 'wipe-out', duration: 500, delay: 2000, params: { to } })
    expect(ops(2000)).toHaveLength(3)
    expect(ops(2700)).toHaveLength(3)
    for (let t = 2730; t <= 6000; t += 1000 / 30) expect(ops(t), `${t} ms`).toEqual([])
  })

  it.each(sides)('a wipe out to the %s clips the whole group by one edge', (to) => {
    const { ops } = lowerThird({ effect: 'wipe-out', duration: 500, delay: 2000, params: { to } })
    const mid = ops(2480)
    expect(mid).toHaveLength(3)
    // one clip each, the group's own, in the group's box
    for (const op of mid) expect(op.clips).toEqual([mid[0]!.clips[0]])
    const rect = 'rect' in mid[0]!.clips[0]!.shape ? mid[0]!.clips[0]!.shape.rect : []
    expect(rect[2]! * rect[3]!).toBeGreaterThan(0)
    expect(rect[2]! * rect[3]!).toBeLessThan(1112 * 200)
    close(apply(mid[0]!.clips[0]!.matrix, 0, 0), [96, 784])
  })

  it.each(sides)('a wipe in from the %s on a group clips the whole group by one edge', (from) => {
    const edge = createShape({ id: 'a', x: 0, y: 0, width: 400, height: 200 })
    const text = createText({ id: 'b', x: 40, y: 40, width: 300, height: 80, text: 'Hello' })
    const group = {
      id: 'g',
      type: 'group',
      x: 100,
      y: 100,
      width: 400,
      height: 200,
      rotation: 0,
      opacity: 1,
      children: [edge, text],
      animation: fx({ effect: 'wipe', duration: 600, params: { from } }),
    } as never
    const pages: Page[] = [{ ...createPage(), elements: [group] }]
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
      pages,
    }
    const plan = planVideo(doc, { pages: [0], perPage: 2000 })
    const p = plan.pages[0]!
    const meta = splitLayers(pages[0]!, 1920, 1080, p.timeline, p.clicks, true).meta
    const input = { meta }
    // the group is one layer here: its children do not move on their own
    const layer = meta.layers.findIndex((l) => l.chain.join() === 'g')
    const at = (t: number) =>
      frameScene(plan, t, () => input)[0]!.ops.find((o) => o.layer === layer)
    expect(at(300)!.clips).toHaveLength(1)
    close(apply(at(300)!.clips[0]!.matrix, 0, 0), [100, 100])
    expect(at(700)!.clips).toEqual([])
  })
})

describe('colour keyframes in the video export (custom-motion-extras.md 12.9)', () => {
  it('a plain shape or line is painted in its colour by the compositor, however many it shows', () => {
    const slow = (id: string, el: CanvasElement, from: string, to: string, field: string) =>
      ({
        ...el,
        id,
        animations: [
          fx({
            effect: 'keyframes',
            duration: 6000,
            params: {
              kf: JSON.stringify([
                { offset: 0, [field]: from },
                { offset: 1, [field]: to },
              ]),
            },
          }),
        ],
      }) as CanvasElement
    const box = { x: 100, y: 100, width: 80, height: 80, fill: '#000000', strokeWidth: 0 }
    // its fill is not to be seen at rest, though another step colours its stroke
    const clear = createShape({ ...box, fill: '#00000000', stroke: '#000000', strokeWidth: 5 })
    const outlined = slow('outlined', clear, '#000000', '#ffffff', 'fillColor')
    const stroked = slow('outlined', clear, '#000000', '#ffffff', 'strokeColor')
    outlined.animations = [...stroked.animations!, ...outlined.animations!]
    const elements = [
      slow('sky', createShape(box), '#000000', '#ffffff', 'fillColor'),
      slow('rule', createLine({ stroke: '#000000' }), '#000000', '#ffffff', 'strokeColor'),
      // a shadow follows the shape, and a colour without alpha has no picture to paint over
      slow(
        'lifted',
        createShape({ ...box, shadow: { x: 0, y: 4, blur: 8, color: '#00000055' } }),
        '#000000',
        '#ffffff',
        'fillColor',
      ),
      slow('ghost', createShape({ ...box, fill: '#00000000' }), '#000000', '#ffffff', 'fillColor'),
      outlined,
      // the picture has its still group's opacity in it
      {
        ...createShape(box),
        type: 'group',
        id: 'faint',
        opacity: 0.5,
        children: [slow('dimmed', createShape(box), '#000000', '#ffffff', 'fillColor')],
      } as unknown as CanvasElement,
      // and a moving one's: its steps' opacity is a factor of it
      {
        ...createShape(box),
        type: 'group',
        id: 'arriving',
        opacity: 0.5,
        animations: [fx({ effect: 'fade', duration: 500 })],
        children: [slow('carried', createShape(box), '#000000', '#ffffff', 'fillColor')],
      } as unknown as CanvasElement,
    ]
    const page: Page = { ...createPage(), elements }
    const t = buildTimeline(page, { width: 960, height: 540, seed: 's' })
    const { meta } = splitLayers(page, 960, 540, t, [])
    const frames = Array.from({ length: 180 }, (_, i) => ({
      local: (i * 1000) / 30,
      ops: pageOps(
        meta,
        samplePage(page, (i * 1000) / 30, { width: 960, height: 540, seed: 's' }),
        new Map(),
        (i * 1000) / 30,
      ),
    }))
    planTints(meta.layers, frames)
    const layerOf = (id: string) => meta.layers.findIndex((l) => l.chain.at(-1) === id)
    for (const id of ['sky', 'rule']) {
      const layer = meta.layers[layerOf(id)]!
      expect(layer.sampled, id).toBeUndefined()
      expect(layer.tints, id).toBeUndefined()
      expect(layer.recolour!.id).toBe(id)
    }
    for (const id of ['lifted', 'ghost', 'outlined', 'dimmed', 'carried']) {
      const layer = meta.layers[layerOf(id)]!
      expect(layer.recolour, id).toBeUndefined()
      expect(layer.sampled!.length, id).toBeGreaterThan(0)
    }
    // in the colour the player writes at that frame
    const op = frames[90]!.ops.find((o) => o.layer === layerOf('sky'))!
    const [r, g, b, a] = tintFrame(op.tint!).fc!
    const sky = meta.layers[op.layer]!.recolour!
    expect(tinted(sky, op.tint!)).toEqual({ ...sky, fill: `rgba(${r},${g},${b},${a})` })
    const line = frames[90]!.ops.find((o) => o.layer === layerOf('rule'))!
    const rule = meta.layers[line.layer]!.recolour!
    expect(tinted(rule, line.tint!)).toEqual({ ...rule, stroke: `rgba(${r},${g},${b},${a})` })
  })

  it("a colour step's layer is drawn from the picture of its colour at that frame", () => {
    const knob = {
      ...createShape({
        x: 100,
        y: 100,
        width: 80,
        height: 80,
        fill: '#3a3f4c',
        // not a plain shape: its shadow follows its colour's alpha
        shadow: { x: 0, y: 4, blur: 8, color: '#00000055' },
      }),
      id: 'knob',
      animations: [
        fx({
          effect: 'keyframes',
          duration: 200,
          params: {
            kf: JSON.stringify([
              { offset: 0, fillColor: '#3a3f4c', x: 0 },
              { offset: 1, fillColor: '#ffb04a', x: 40 },
            ]),
          },
        }),
      ],
    }
    const page: Page = { ...createPage(), elements: [knob] }
    const t = buildTimeline(page, { width: 960, height: 540, seed: 's' })
    const { meta } = splitLayers(page, 960, 540, t, [])
    const layer = meta.layers.findIndex((l) => l.chain.at(-1) === 'knob')
    // drawn from its pictures (not as the player shows it), moved by the compositor
    expect(meta.layers[layer]!.sampled).toBeUndefined()
    const frames = [0, 100, 200, 300].map((local) => ({
      local,
      ops: pageOps(
        meta,
        samplePage(page, local, { width: 960, height: 540, seed: 's' }),
        new Map(),
        local,
      ),
    }))
    const at = (i: number) => frames[i]!.ops.find((op) => op.layer === layer)!
    expect(at(0).tint).toBe('fc#3a3f4cff')
    expect(at(1).tint).toBe('fc#987756ff')
    expect(at(2).tint).toBe('fc#ffb04aff')
    expect(at(1).matrix[4]).toBeCloseTo(20, 0)
    planTints(meta.layers, frames)
    // one picture a colour: the held end is the same colour
    expect(meta.layers[layer]!.tints).toEqual(['fc#3a3f4cff', 'fc#987756ff', 'fc#ffb04aff'])
    expect(tintFrame('fc#987756ff')).toEqual({ fc: [152, 119, 86, 1] })
    // the frame draws the picture of its colour
    const log: string[] = []
    const pic = (name: string) => ({
      image: { name } as unknown as CanvasImageSource,
      rect: { x: 0, y: 0, w: 80, h: 80 },
    })
    const drawn: DrawnPage = {
      meta,
      layers: meta.layers.map((_, i) =>
        i === layer
          ? { picture: pic('own'), tints: new Map([['fc#987756ff', pic('mid')]]) }
          : { picture: null },
      ),
      placement: { scale: 1, x: 0, y: 0 },
    }
    const ctx = {
      canvas: { width: 960, height: 540 },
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
      drawImage(image: { name?: string }) {
        log.push(image.name ?? '')
      },
    } as unknown as Ctx2D
    drawFrame(
      ctx,
      [{ page: 0, ops: [at(1)] }],
      () => drawn,
      () => {
        throw new Error('no scratch')
      },
    )
    drawFrame(
      ctx,
      [{ page: 0, ops: [at(3)] }],
      () => drawn,
      () => {
        throw new Error('no scratch')
      },
    )
    // a colour without a picture of its own falls back to the layer's picture
    expect(log).toEqual(['mid', 'own'])
  })

  it('past 64 colours the layer is drawn as the player shows it', () => {
    const layers = [{ chain: ['a'] }] as {
      chain: string[]
      tints?: string[]
      sampled?: { from: number; to: number }[]
    }[]
    const frames = Array.from({ length: 70 }, (_, i) => ({
      local: i * 10,
      ops: [{ layer: 0, tint: `fc#0000${(i + 16).toString(16)}ff` }],
    }))
    frames.push({ local: 700, ops: [{ layer: 0, tint: undefined as unknown as string }] })
    planTints(layers, frames)
    expect(layers[0]!.tints).toBeUndefined()
    expect(layers[0]!.sampled).toEqual([{ from: 0, to: 700 }])
  })
})
