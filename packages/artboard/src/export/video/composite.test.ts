// SPDX-License-Identifier: Apache-2.0
// Element masks and blends in the MP4/WebM compositor (docs/spec/motion/masks-blend.md,
// 10.5): a group's own clip stays while its children move under it, a keyframes clip
// replaces the static one, a blended element is a layer of its own drawn with its blend.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { keyframesParam, type Keyframe } from '../../animation/effects/keyframes'
import { drawFrame, type Ctx2D, type DrawnPage } from './draw'
import { pageTexts, planVideo } from './plan'
import { clipOf } from './scene'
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
  const at = (local: number) => sampleAt(plan, 0, { meta, texts: pageTexts(page) }, local)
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

  // docs/spec/video.md, 11, Slots: a filled slot's clip covers its box
  it('a cover clip fills its box in the video export', () => {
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
        set: (t, key, v) => ((t[key as string] = v), true),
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
  })
})
