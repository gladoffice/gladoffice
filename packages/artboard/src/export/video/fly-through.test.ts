// SPDX-License-Identifier: Apache-2.0
// The fly-through in a video export (docs/spec/fly-through.md, 5).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, Page } from '../../types'
import {
  createDocument,
  createGroup,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { frameTime, pageFrames, planVideo, videoAt } from './plan'
import { frameScene, type PageMeta } from './scene'
import { splitLayers } from './split'
import { drawFrame, type Ctx2D, type DrawnPage, type Picture } from './draw'
import { planeMatrix, flyThroughDrive, flyThroughPlanes } from './fly-through'
import { canvasOf } from '../../fly-through/slides'
import { flyThroughTrack } from '../../fly-through/track'
import { canvasPlanes } from '../../fly-through/canvas/camera'

const page = (): Page => ({ ...createPage(), elements: [createShape({ x: 100, y: 100 })] })

const deck = (flyThrough?: ArtboardDocument['flyThrough']): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'deck',
  pages: [page(), page(), page()],
  ...(flyThrough ? { flyThrough } : {}),
})

const strip = (doc: ArtboardDocument): ArtboardDocument => ({
  ...doc,
  flyThrough: {
    kind: 'strip',
    theme: 'meadow',
    stops: { [doc.pages[1]!.id]: { duration: 1000, ease: 'linear' } },
  },
})

/** one layer on a 1920 × 1080 page */
const meta: PageMeta = {
  width: 1920,
  height: 1080,
  targets: {},
  layers: [{ chain: [], rect: { x: 0, y: 0, w: 1920, h: 1080 } }],
}

describe('the fly-through in a video export', () => {
  it('a deck with a fly-through exports video whose frames between two slides show the move', async () => {
    const doc = strip(deck())
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
    // the fly-through's move replaces the slide transition: the arriving stop's duration
    expect(plan.flyThrough?.track.stops).toHaveLength(3)
    expect(plan.pages.map((p) => p.stop)).toEqual([0, 1, 2])
    expect(plan.pages[1]!.move).toEqual({ from: 0, to: 1, duration: 1000, full: 1000 })
    expect(plan.pages[1]!.transition).toBeUndefined()
    // the frames of the move draw the page before too
    expect(videoAt(plan, 3500).previous).toEqual({ index: 0, local: 3500 })
    expect(pageFrames(plan, 0, 10).at(-1)).toBe(3900)

    const planes = await flyThroughPlanes(plan.flyThrough!)
    const input = () => ({ meta })
    // at rest: the slide over its stop, its fill under the fly-through
    const rest = frameScene(plan, 1000, input, 0, planes)
    expect(rest).toHaveLength(1)
    expect(rest[0]!.under).toEqual({ t: 0, fills: [{ page: 0, alpha: 1 }] })
    expect(rest[0]!.plane).toBeUndefined()
    // halfway along the move: the fly-through between the stops, both slides on it, the camera's
    // world position (1920 px a stop) carrying them left
    const mid = frameScene(plan, 3500, input, 0, planes)
    expect(mid[0]!.under!.t).toBeCloseTo(0.5)
    expect(mid[0]!.under!.fills).toEqual([
      { page: 0, alpha: 1 },
      { page: 1, alpha: 0.5 },
    ])
    expect(mid.map((d) => d.page)).toEqual([0, 1])
    expect(mid[0]!.plane!.matrix[4]).toBeCloseTo(-960)
    expect(mid[1]!.plane!.matrix[4]).toBeCloseTo(960)
    expect(mid.every((d) => d.plane!.opacity === 1)).toBe(true)
    // the frame draws the fills, then the fly-through, then the slides
    const log: string[] = []
    const pic = (name: string): Picture => ({
      image: { name } as unknown as CanvasImageSource,
      rect: { x: 0, y: 0, w: 1920, h: 1080 },
    })
    const drawn = (i: number): DrawnPage => ({
      meta,
      layers: [{ picture: pic(`slide${i}`) }],
      placement: { scale: 0.5, x: 0, y: 0 },
      backdrop: pic(`fill${i}`),
    })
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
        log.push(image.name ?? 'buffer')
      },
    } as unknown as Ctx2D
    const scratch = () => ({ canvas: { name: 'buffer' } as unknown as CanvasImageSource, ctx })
    drawFrame(ctx, mid, drawn, scratch, pic('flyThrough'))
    expect(log).toEqual(['fill0', 'fill1', 'flyThrough', 'slide0', 'buffer', 'slide1', 'buffer'])
    // the slide after the move rests on its own stop
    expect(frameScene(plan, 4500, input, 0, planes)[0]!.under!.t).toBe(1)
    expect(frameTime(45, 10)).toBe(4500)
  })

  it.each([
    ['a deck on a 2D canvas over a road exports video frames that show both moves', 'deck'],
    [
      "a video on a 2D canvas exports frames with the world under the canvas and its scenes laid out by the canvas's planes",
      'video',
    ],
  ] as const)('%s', async (_name, kind) => {
    const doc = { ...deck(), kind }
    const [a, b, c] = doc.pages
    a!.advanceAfter = b!.advanceAfter = 3000
    doc.flyThrough = {
      kind: 'road',
      theme: 'sunset',
      slides: 'canvas',
      depth: { tilt: 8 },
      tiltAtRest: true,
      boards: {
        [a!.id]: { x: 0, y: 0 },
        [b!.id]: { x: 1300, y: -300, rotation: 10, scale: 0.8 },
        // The unexported third board is outside the viewport during this move.
        [c!.id]: { x: 6000, y: 6000 },
      },
      stops: { [b!.id]: { duration: 1000, ease: 'linear' } },
    }
    const plan = planVideo(doc, { pages: [0, 1], perPage: 3000 })
    const vs = plan.flyThrough!
    expect(vs.track.scenery).toBe(true)
    const canvas = canvasOf(vs.flyThrough)!
    const track = flyThroughTrack(canvas, vs.track.stops, vs.track)
    const planes = await flyThroughPlanes(structuredClone(vs))
    const at = (ms: number) => frameScene(plan, ms, () => ({ meta }), 0, planes)
    const mid = at(3500)
    expect(mid[0]!.under).toEqual({
      t: 0.5,
      fills: [
        { page: 0, alpha: 1 },
        { page: 1, alpha: 0.5 },
      ],
      moving: 1,
    })
    const shots = canvasPlanes(track, 0.5).sort((a, b) => a.z - b.z)
    expect(shots).toHaveLength(2)
    expect(mid.map(({ page, plane }) => ({ page, matrix: plane?.matrix }))).toEqual(
      shots.map(({ index, transform }) => ({
        page: index,
        matrix: planeMatrix(transform, doc.width, doc.height),
      })),
    )
    const rest = canvasPlanes(track, 1).find((p) => p.index === 1)!
    expect(at(4500)[0]).toMatchObject({
      page: 1,
      under: { t: 1 },
      plane: { matrix: planeMatrix(rest.transform, doc.width, doc.height) },
    })
  })

  it.each([
    ['a flat deck exports its own transitions over the moving world', 'deck'],
    [
      "a flat video plays its scene's own transition while the world moves behind it over the transition's time",
      'video',
    ],
  ] as const)('%s', async (_name, kind) => {
    const doc = strip({ ...deck(), kind })
    doc.flyThrough!.slides = 'flat'
    for (const p of doc.pages) p.advanceAfter = 3000
    doc.pages[1]!.transition = { effect: 'push', duration: 500 }
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
    const planes = await flyThroughPlanes(plan.flyThrough!)
    const input = () => ({ meta })
    const mid = frameScene(plan, 3250, input, 0, planes)
    const plain = frameScene(
      planVideo(
        { ...doc, flyThrough: undefined },
        {
          pages: [0, 1, 2],
          perPage: 3000,
        },
      ),
      3250,
      input,
    )
    expect(mid[0]!.under?.t).toBeCloseTo(0.5)
    expect(mid.map(({ under: _under, ...draw }) => draw)).toEqual(plain)
    expect(frameScene(plan, 3600, input, 0, planes)[0]!.under?.t).toBe(1)
    const afterCut = frameScene(plan, 6500, input, 0, planes)
    expect(afterCut).toHaveLength(1)
    expect(afterCut[0]!.under!.t).toBeGreaterThan(1)
    expect(afterCut[0]!.under!.t).toBeLessThan(2)
    doc.pages[1]!.transition = { effect: 'push', duration: 1800 }
    expect(planVideo(doc, { pages: [0, 1, 2], perPage: 3000 }).pages[1]!.move?.duration).toBe(1800)
    doc.pages[1]!.advanceAfter = 600
    const short = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
    expect(short.pages[1]!.move?.duration).toBe(600)
    expect(short.pages[1]!.transition?.duration).toBe(600)
  })

  it('a video follows zoom reveal: the arriving slide content fades in by t', async () => {
    const doc = strip(deck())
    const arriving = doc.pages[1]!
    doc.flyThrough!.stops![arriving.id] = { duration: 1000, ease: 'linear', reveal: true }
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
    const shape = arriving.elements[0]!.id
    expect(plan.flyThrough!.reveal).toEqual({ 1: [shape] })
    const planes = await flyThroughPlanes(plan.flyThrough!)
    const own: PageMeta = { ...meta, layers: [{ chain: [shape], rect: meta.layers[0]!.rect }] }
    const input = () => ({ meta: own })
    const alphaOf = (ms: number) =>
      frameScene(plan, ms, input, 0, planes).find((d) => d.page === 1)?.ops[0]?.alpha
    // a quarter of the way: far, hidden; nearly there: almost whole; at rest: whole
    expect(alphaOf(3250)).toBe(0)
    expect(alphaOf(3950)).toBeGreaterThan(0.9)
    expect(alphaOf(4500)).toBe(1)
  })

  it("a video's zoom reveal fades a wrapped body, not the title beside it", async () => {
    const doc = strip({ ...deck(), kind: 'video' })
    for (const p of doc.pages) p.advanceAfter = 3000
    const arriving = doc.pages[1]!
    const time = { start: 0 }
    const title = createText({ id: 'title', role: 'heading', time })
    const body = createText({ id: 'body' })
    const group = createGroup({ id: 'group', children: [title, body], time })
    arriving.elements = [group]
    doc.flyThrough!.stops![arriving.id] = { duration: 1000, ease: 'linear', reveal: true }
    const plan = planVideo(doc, { pages: [0, 1], perPage: 3000 })
    expect(plan.flyThrough!.reveal).toEqual({ 1: [body.id] })
    const planned = plan.pages[1]!
    const { meta: scene } = splitLayers(
      arriving,
      doc.width,
      doc.height,
      planned.timeline,
      planned.clicks,
      true,
      true,
      true,
      plan.flyThrough!.reveal![planned.stop!],
    )
    expect(scene.layers.map((l) => l.chain)).toEqual([
      [],
      [group.id, title.id],
      [group.id, body.id],
    ])
    const planes = await flyThroughPlanes(plan.flyThrough!)
    const input = (i: number) => ({ meta: i === 1 ? scene : meta })
    const draw = frameScene(plan, 3250, input, 0, planes).find((d) => d.page === 1)!
    expect(draw.ops.slice(1).map((op) => op.alpha)).toEqual([1, 0])
  })

  it('a video with a fly-through exports frames whose scene changes show the move', async () => {
    const doc = strip({ ...deck(), kind: 'video' })
    for (const p of doc.pages) p.advanceAfter = 3000
    // the scene's own transition is kept but not played
    doc.pages[1]!.transition = { effect: 'fade', duration: 500 }
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 5000 })
    expect(plan.flyThrough?.track.stops).toHaveLength(3)
    expect(plan.pages[1]!.move).toEqual({ from: 0, to: 1, duration: 1000, full: 1000 })
    expect(plan.pages[1]!.transition).toBeUndefined()
    const planes = await flyThroughPlanes(plan.flyThrough!)
    const mid = frameScene(plan, 3500, () => ({ meta }), 0, planes)
    expect(mid[0]!.under!.t).toBeCloseTo(0.5)
    expect(mid.map((d) => d.page)).toEqual([0, 1])
  })

  it("a move's frames draw the fly-through moving the way the move goes, a rest frame standing", async () => {
    const doc = strip({ ...deck(), kind: 'video' })
    for (const p of doc.pages) p.advanceAfter = 3000
    const forward = planVideo(doc, { pages: [0, 1, 2], perPage: 5000 })
    const planes = await flyThroughPlanes(forward.flyThrough!)
    const under = (plan: typeof forward, ms: number) =>
      frameScene(plan, ms, () => ({ meta }), 0, planes)[0]!.under!
    expect(under(forward, 1000).moving).toBeUndefined()
    expect(under(forward, 3500).moving).toBe(1)
    expect(under(forward, 4500).moving).toBeUndefined()
    // scenes in the other order: the move goes back
    const back = planVideo(doc, { pages: [1, 0], perPage: 5000 })
    expect(back.pages[1]!.move?.from).toBe(1)
    expect(under(back, 3200).moving).toBe(-1)
  })

  it("the video driver rests at each scene's stop and eases through the move a scene enters with", () => {
    const doc = strip({ ...deck(), kind: 'video' })
    for (const p of doc.pages) p.advanceAfter = 3000
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 5000 })
    const stops = plan.pages.map((p) => p.stop)
    const drive = (ms: number, reduced = false) =>
      flyThroughDrive(plan.flyThrough!, stops, videoAt(plan, ms), reduced)
    expect(drive(1000)).toEqual({ t: 0, u: 1 })
    // the move is the arriving scene's first 1000 ms (its stop's duration, linear)
    expect(drive(3250).t).toBeCloseTo(0.25)
    expect(drive(3250).u).toBeCloseTo(0.25)
    expect(drive(3750).t).toBeCloseTo(0.75)
    // then the camera rests at the scene's stop
    expect(drive(4500)).toEqual({ t: 1, u: 1 })
    // the third scene's move takes the strip's default 1600 ms
    expect(drive(8000)).toEqual({ t: 2, u: 1 })
    // reduced motion: a cut to the arriving stop
    expect(drive(3250, true)).toEqual({ t: 1, u: 1 })
    // a scene shorter than its move plays it faster
    doc.pages[1]!.advanceAfter = 500
    const short = planVideo(doc, { pages: [0, 1, 2], perPage: 5000 })
    expect(short.pages[1]!.move).toEqual({ from: 0, to: 1, duration: 500, full: 1000 })
    expect(
      flyThroughDrive(
        short.flyThrough!,
        short.pages.map((p) => p.stop),
        videoAt(short, 3250),
      ).t,
    ).toBeCloseTo(0.5)
  })

  it('a deck without a fly-through plans its transitions as before', () => {
    const doc = deck()
    doc.pages[1]!.transition = { effect: 'fade', duration: 500 }
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
    expect(plan.flyThrough).toBeUndefined()
    expect(plan.pages[1]!.transition?.duration).toBe(500)
    expect(plan.pages[1]!.move).toBeUndefined()
  })

  it('a plane transform becomes the matrix of the page it moves, perspective included', () => {
    expect(planeMatrix('none', 100, 50)).toEqual([1, 0, 0, 1, 0, 0])
    expect(planeMatrix('translateX(25px)', 100, 50)).toEqual([1, 0, 0, 1, 25, 0])
    // pushed back by D under perspective D: half the size about the frame's centre
    const m = planeMatrix('translate3d(0px, 0px, -100px)', 100, 50, 100)
    expect(m.map((v) => Math.round(v * 1000) / 1000)).toEqual([0.5, 0, 0, 0.5, 25, 12.5])
  })
})
