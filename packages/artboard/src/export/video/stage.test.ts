// SPDX-License-Identifier: Apache-2.0
// The continuous stage in a video export (docs/spec/slides-stage.md, 5).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { frameTime, pageFrames, planVideo, videoAt } from './plan'
import { frameScene, type PageMeta } from './scene'
import { drawFrame, type Ctx2D, type DrawnPage, type Picture } from './draw'
import { planeMatrix, stagePlanes } from './stage'

const page = (): Page => ({ ...createPage(), elements: [createShape({ x: 100, y: 100 })] })

const deck = (stage?: ArtboardDocument['stage']): ArtboardDocument => ({
  ...createDocument({ width: 1920, height: 1080 }),
  kind: 'deck',
  pages: [page(), page(), page()],
  ...(stage ? { stage } : {}),
})

const strip = (doc: ArtboardDocument): ArtboardDocument => ({
  ...doc,
  stage: {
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

describe('the stage in a video export', () => {
  it('a deck with a stage exports video whose frames between two slides show the move', async () => {
    const doc = strip(deck())
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
    // the stage's move replaces the slide transition: the arriving stop's duration
    expect(plan.stage?.track.stops).toHaveLength(3)
    expect(plan.pages.map((p) => p.stop)).toEqual([0, 1, 2])
    expect(plan.pages[1]!.move).toEqual({ from: 0, to: 1, duration: 1000, full: 1000 })
    expect(plan.pages[1]!.transition).toBeUndefined()
    // the frames of the move draw the page before too
    expect(videoAt(plan, 3500).previous).toEqual({ index: 0, local: 3500 })
    expect(pageFrames(plan, 0, 10).at(-1)).toBe(3900)

    const planes = await stagePlanes(plan.stage!)
    const input = () => ({ meta })
    // at rest: the slide over its stop, its fill under the stage
    const rest = frameScene(plan, 1000, input, 0, planes)
    expect(rest).toHaveLength(1)
    expect(rest[0]!.under).toEqual({ t: 0, fills: [{ page: 0, alpha: 1 }] })
    expect(rest[0]!.plane).toBeUndefined()
    // halfway along the move: the stage between the stops, both slides on it, the camera's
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
    // the frame draws the fills, then the stage, then the slides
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
    drawFrame(ctx, mid, drawn, scratch, pic('stage'))
    expect(log).toEqual(['fill0', 'fill1', 'stage', 'slide0', 'buffer', 'slide1', 'buffer'])
    // the slide after the move rests on its own stop
    expect(frameScene(plan, 4500, input, 0, planes)[0]!.under!.t).toBe(1)
    expect(frameTime(45, 10)).toBe(4500)
  })

  it('a deck without a stage plans its transitions as before', () => {
    const doc = deck()
    doc.pages[1]!.transition = { effect: 'fade', duration: 500 }
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
    expect(plan.stage).toBeUndefined()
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
