// SPDX-License-Identifier: Apache-2.0
// Page transitions drawn by a clip polygon and a fade in the MP4/WebM compositor
// (docs/spec/motion/build-foundation.md, Transitions):
// through planVideo, frameScene and drawFrame, on a pixel grid, the incoming page covers
// exactly the cells the show's CSS keyframes uncover (its clip-path polygon, filled
// nonzero), with the keyframes' opacity, over the page before.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { transitionFrame } from '../../animation/transition-frame'
import { drawFrame, type Ctx2D, type DrawnPage } from './draw'
import { pageTexts, planVideo, videoAt } from './plan'
import { frameScene, type PageInput } from './scene'
import { splitLayers } from './split'

const W = 1000
const H = 500
const CELL = 10
const TR = 800

/** two scenes of 1.5 s, the second coming in with `effect` */
function twoPages(effect: string) {
  const page = (fill: string): Page => ({
    ...createPage(),
    elements: [createShape({ width: W, height: H, fill })],
    advanceAfter: 1500,
  })
  const doc: ArtboardDocument = {
    ...createDocument({ width: W, height: H }),
    kind: 'video',
    pages: [page('#c03030'), { ...page('#2050c0'), transition: { effect, duration: TR } }],
  } as ArtboardDocument
  const plan = planVideo(doc, { pages: [0, 1], perPage: 1500 })
  const inputs: PageInput[] = plan.pages.map((p) => {
    const pg = doc.pages[p.index]!
    const { meta } = splitLayers(pg, W, H, p.timeline, p.clicks, true)
    return { meta, texts: pageTexts(pg) }
  })
  return { plan, inputs }
}

/** nonzero winding of point (x, y) in polygon `p` (x y pairs) */
function insideNonzero(p: number[], x: number, y: number): boolean {
  let wn = 0
  for (let i = 0; i < p.length; i += 2) {
    const ax = p[i]!
    const ay = p[i + 1]!
    const bx = p[(i + 2) % p.length]!
    const by = p[(i + 3) % p.length]!
    const cross = (bx - ax) * (y - ay) - (x - ax) * (by - ay)
    if (ay <= y && by > y && cross > 0) wn++
    else if (ay > y && by <= y && cross < 0) wn--
  }
  return wn !== 0
}

/**
 * The frame at `t` as cells holding how much of the incoming page shows (0: the page
 * before, 1: the new page): drawFrame on a context that keeps the transform, polygon and
 * rectangle clips and the alpha, and fills a layer's picture (its page's number) where the
 * clips let it through.
 */
function rasterise(effect: string, t: number) {
  const { plan, inputs } = twoPages(effect)
  const scene = frameScene(plan, t, (i) => inputs[i]!)
  const cols = W / CELL
  const rows = H / CELL
  type Clip = (x: number, y: number) => boolean
  const context = (cells: number[]) => {
    let m = [1, 0, 0, 1, 0, 0]
    let clips: Clip[] = []
    let path: number[] = []
    let rect: Clip | null = null
    const stack: { m: number[]; clips: Clip[]; alpha: number }[] = []
    const map = (x: number, y: number) => [
      m[0]! * x + m[2]! * y + m[4]!,
      m[1]! * x + m[3]! * y + m[5]!,
    ]
    const target: Record<string, unknown> = {
      canvas: { width: W, height: H },
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      filter: 'none',
      fillStyle: '#000',
      save: () => stack.push({ m: [...m], clips: [...clips], alpha: target.globalAlpha as number }),
      restore: () => {
        const s = stack.pop()!
        m = s.m
        clips = s.clips
        target.globalAlpha = s.alpha
      },
      setTransform: (...a: number[]) => (m = a),
      beginPath: () => {
        path = []
        rect = null
      },
      moveTo: (x: number, y: number) => path.push(...map(x, y)),
      lineTo: (x: number, y: number) => path.push(...map(x, y)),
      closePath: () => {},
      rect: (x: number, y: number, w: number, h: number) => {
        const [ax, ay] = map(x, y)
        const [bx, by] = map(x + w, y + h)
        const [x0, x1] = [Math.min(ax!, bx!), Math.max(ax!, bx!)]
        const [y0, y1] = [Math.min(ay!, by!), Math.max(ay!, by!)]
        rect = (px, py) => px >= x0 && px < x1 && py >= y0 && py < y1
      },
      clip: () => {
        if (rect) clips.push(rect)
        else if (path.length >= 6) {
          const poly = [...path]
          clips.push((px, py) => insideNonzero(poly, px, py))
        }
      },
      fillRect: () => cells.fill(0),
      clearRect: () => cells.fill(NaN),
      drawImage: (image: { value?: number; cells?: number[] }) => {
        const a = Math.min(1, Math.max(0, target.globalAlpha as number))
        for (let j = 0; j < rows; j++)
          for (let i = 0; i < cols; i++) {
            const x = i * CELL + CELL / 2
            const y = j * CELL + CELL / 2
            if (!clips.every((c) => c(x, y))) continue
            const k = j * cols + i
            // a layer's picture is its page's number; a buffer, the cells drawn on it
            const src = image.cells ? image.cells[k]! : image.value!
            if (Number.isNaN(src)) continue
            cells[k] = Number.isNaN(cells[k]!) ? src : cells[k]! * (1 - a) + src * a
          }
      },
    }
    return new Proxy(target, {
      get: (t, key) => (key in t ? t[key as string] : () => {}),
      set: (t, key, v) => ((t[key as string] = v), true),
    }) as unknown as Ctx2D
  }
  const frame = new Array<number>(cols * rows).fill(0)
  const buffer = new Array<number>(cols * rows).fill(NaN)
  const bufferCtx = context(buffer)
  const pages = inputs.map((input, n): DrawnPage => ({
    meta: input.meta,
    layers: input.meta.layers.map(() => ({
      picture: { image: { value: n } as never, rect: { x: 0, y: 0, w: W, h: H } },
    })),
    placement: { scale: 1, x: 0, y: 0 },
  }))
  drawFrame(
    context(frame),
    scene,
    (i) => pages[i]!,
    () => ({ canvas: { cells: buffer } as never, ctx: bufferCtx }),
  )
  return {
    at: (x: number, y: number) => frame[Math.floor(y / CELL) * cols + Math.floor(x / CELL)]!,
  }
}

/** what the show's CSS draws: the new page inside its clip-path polygon at its opacity */
function expected(effect: string, local: number) {
  const f = transitionFrame(effect, TR, local)
  const poly = f.polygon!.map((v, i) => (v / 100) * (i % 2 ? H : W))
  const opacity = f.opacity ?? 1
  return (x: number, y: number) => (insideNonzero(poly, x, y) ? opacity : 0)
}

describe('page transitions in the video export (build-foundation.md, Transitions)', () => {
  for (const effect of ['grid-push', 'eraser-wipe']) {
    it(`${effect} draws the show's clip polygon and opacity over the page before`, () => {
      const { plan } = twoPages(effect)
      expect(plan.pages[1]!.transition?.effect).toBe(effect)
      const start = plan.pages[1]!.start
      for (const local of [0, 100, 200, 300, 400, 500, 600, 700]) {
        const t = start + local
        expect(videoAt(plan, t).transition?.local).toBeCloseTo(local, 6)
        const { at } = rasterise(effect, t)
        const want = expected(effect, local)
        let wrong = 0
        for (let y = CELL / 2; y < H; y += CELL)
          for (let x = CELL / 2; x < W; x += CELL)
            if (Math.abs(at(x, y) - want(x, y)) > 1e-6) wrong++
        expect(wrong, `${effect} at ${local} ms`).toBe(0)
      }
      // done: only the new page
      const { at } = rasterise(effect, start + TR)
      expect(at(5, 5)).toBe(1)
      expect(at(W - 5, H - 5)).toBe(1)
    })
  }

  it('grid-push: the left column rises first, all six from the bottom', () => {
    const { plan } = twoPages('grid-push')
    const { at } = rasterise('grid-push', plan.pages[1]!.start + 200)
    // the bottom of every risen column shows the new page, the top of the last the old one
    expect(at(W / 12, H - 5)).toBe(1)
    expect(at(W / 12, H / 2)).toBe(1)
    expect(at(W - W / 12, 5)).toBe(0)
  })

  it('eraser-wipe: the wiped part shows the new page fully, the rest the old one', () => {
    const { plan } = twoPages('eraser-wipe')
    // an eraser reveals the new page fully: only the clip moves (owner decision, 2026-11-16)
    for (const local of [0, 200, 400, 600]) {
      expect(transitionFrame('eraser-wipe', TR, local).opacity ?? 1).toBe(1)
    }
    const { at } = rasterise('eraser-wipe', plan.pages[1]!.start + 400)
    expect(at(5, H / 2)).toBe(1)
    expect(at(W - 5, H / 2)).toBe(0)
  })
})
