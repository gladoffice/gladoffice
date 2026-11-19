// SPDX-License-Identifier: Apache-2.0
// Living Photo in the video export (docs/spec/living-photo.md, 5): a living picture is a
// layer that draws its own frames, from the runtime at the output size, on the step's clock,
// placed as the picture shows in its box; one picture exports as a one-page document of its
// frame. The runtime is a fake here: Node has no WebGL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LivingPlan } from '@gladoffice/living-photo'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_LIVING: true,
}))

const fake = vi.hoisted(() => ({
  frames: [] as { plan: LivingPlan; w: number; h: number; t: number }[],
  gl: true,
}))
vi.mock('@gladoffice/living-photo/runtime', () => ({
  livingRuntime: () => ({
    prepare: async () => fake.gl,
    mount: () => ({ a: [], u: () => {} }),
    frame: async (plan: LivingPlan, w: number, h: number, t: number) => {
      fake.frames.push({ plan, w, h, t })
      return fake.gl ? { width: w, height: h, close: () => {} } : null
    },
    still: async () => null,
    dispose: () => {},
  }),
}))

import type { ArtboardDocument, ElementAnimation, ImageElement, Page } from '../../types'
import { createDocument, createImage, createPage, createShape } from '../../utils/factory'
import { buildTimeline, pageContext } from '../../animation/timeline'
import { planVideo } from './plan'
import { allSteps, sampledStep, splitLayers } from './split'
import { sampleAt } from './scene'
import { livingClip, livingClock, livingReader } from './living'
import { livingPictureDocument } from './living-picture'

const clock = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'living-photo',
  trigger: 'loop',
  duration: 4000,
  delay: 0,
  order: 0,
  params: { still: 1000 },
  ...over,
})
const photo = (over: Partial<ImageElement> = {}): ImageElement => ({
  ...createImage({ src: 'data:image/png;base64,iVBORw0KGgo=', width: 400, height: 300 }),
  id: 'sea',
  x: 40,
  y: 30,
  naturalAspect: 4 / 3,
  living: { v: 1, seed: 9, layers: [{ kind: 'clouds', amount: 0.6, speed: 1, drift: 0 }] },
  animation: clock(),
  ...over,
})
const docOf = (...elements: Page['elements']): ArtboardDocument => ({
  ...createDocument({ width: 800, height: 600 }),
  kind: 'design',
  pages: [{ ...createPage(), elements, advanceAfter: 8000 }],
})
const layersOf = (doc: ArtboardDocument) => {
  const plan = planVideo(doc, { pages: [0], perPage: 8000 })
  const p = plan.pages[0]!
  return { plan, meta: splitLayers(doc.pages[0]!, 800, 600, p.timeline, p.clicks).meta }
}

/** a 2D canvas that records what is drawn on it */
class FakeCanvas {
  calls: string[] = []
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    const calls = this.calls
    const log =
      (name: string) =>
      (...args: unknown[]) =>
        calls.push(`${name}(${args.map((a) => (typeof a === 'object' ? 'img' : a)).join(',')})`)
    return new Proxy(
      { calls },
      {
        get: (_t, key: string) => (key === 'canvas' ? this : log(key)),
        set: (_t, key: string, value) => (calls.push(`${key}=${value}`), true),
      },
    )
  }
}
const realCanvas = globalThis.OffscreenCanvas
beforeEach(() => {
  fake.frames.length = 0
  fake.gl = true
  globalThis.OffscreenCanvas = FakeCanvas as unknown as typeof OffscreenCanvas
})
afterEach(() => {
  globalThis.OffscreenCanvas = realCanvas
})

describe('Living Photo in the video export', () => {
  it('split marks a living picture as a clip that draws its own frames', () => {
    const doc = docOf(createShape(), photo())
    const { plan, meta } = layersOf(doc)
    const layer = meta.layers.find((l) => l.media === 'sea')!
    expect(layer).toMatchObject({ media: 'sea', living: true, clock: 0 })
    // never captured frame by frame
    expect(layer.sampled).toBeUndefined()
    const step = allSteps(plan.pages[0]!.timeline).find((s) => s.id === 'sea')!
    expect(sampledStep(step)).toBe(false)
    // the frames' clock: ms into the loop, from the step's start
    const op = sampleAt(plan, 0, { meta }, 2500).ops.find(
      (o) => o.layer === meta.layers.indexOf(layer),
    )!
    expect(op.clip).toBe(2.5)
    expect(op.clipBox).toMatchObject({ w: 400, h: 300 })
    // with the switch's step gone (reduced motion), the picture is a plain one: its still
    const plain = docOf(photo({ animation: undefined }))
    expect(layersOf(plain).meta.layers.some((l) => l.living)).toBe(false)
  })

  it("a living picture's frames come from the runtime at the output size", async () => {
    const el = photo()
    const lp = buildTimeline(docOf(el).pages[0]!, pageContext(docOf(el), docOf(el).pages[0]!))
      .loops![0]!.lp!
    const clip = livingClip(el, lp, 2)
    expect(clip).toMatchObject({ width: 800, height: 600 })
    const reader = (await livingReader(clip))!
    const frame = (await reader.frame(1.5)) as unknown as FakeCanvas
    expect(fake.frames).toEqual([{ plan: lp, w: 800, h: 600, t: 1500 }])
    expect(frame).toMatchObject({ width: 800, height: 600 })
    // the box's look: the runtime's frame is the box's content, flipped as the photo
    const flipped = livingClip(photo({ flipH: true, radius: 20 }), lp, 1)
    const drawn = (await (await livingReader(flipped))!.frame(0)) as unknown as FakeCanvas
    expect(drawn.calls).toContain('roundRect(0,0,400,300,20)')
    expect(drawn.calls).toContain('scale(-1,1)')
    expect(drawn.calls.some((c) => c.startsWith('drawImage(img'))).toBe(true)
    // a frame at most 2048 px on its long side, as the runtime draws it
    expect(livingClip(photo({ width: 3000, height: 1500 }), lp, 2)).toMatchObject({
      width: 2048,
      height: 1024,
    })
    // without WebGL there is no reader: the still shows and the notice says so
    fake.gl = false
    expect(await livingReader(clip)).toBeNull()
  })

  it('the frame at t and at t + period are drawn from the same phase', async () => {
    const lp = { d: 4000 } as LivingPlan
    expect(livingClock(lp, 0.5)).toBe(500)
    expect(livingClock(lp, 4.5)).toBe(livingClock(lp, 0.5))
    expect(livingClock(lp, 8)).toBe(0)
    // a bounded loop rests at its still after its periods (the end of the last one)
    expect(livingClock({ ...lp, r: 2 }, 5)).toBe(1000)
    expect(livingClock({ ...lp, r: 2 }, 9)).toBe(8000)
    const el = photo()
    const reader = (await livingReader(livingClip(el, { ...lp, d: 4000 } as LivingPlan, 1)))!
    await reader.frame(1.25)
    await reader.frame(5.25)
    expect(fake.frames.map((f) => f.t)).toEqual([1250, 1250])
  })

  it('the export of one picture makes a one-page document of its frame', () => {
    const el = photo({ rotation: 30, flipH: true, shadow: undefined })
    const source = docOf(createShape(), el)
    const doc = livingPictureDocument(source, el)
    expect(doc.pages).toHaveLength(1)
    expect(doc).toMatchObject({ width: 400, height: 300, kind: 'design' })
    const [only] = doc.pages[0]!.elements as ImageElement[]
    expect(doc.pages[0]!.elements).toHaveLength(1)
    expect(only).toMatchObject({ x: 0, y: 0, rotation: 0, flipH: true, living: el.living })
    // two periods by default, or as many as asked
    expect(planVideo(doc, { pages: [0], perPage: 5000 }).duration).toBe(8000)
    const three = livingPictureDocument(source, el, 3)
    expect(planVideo(three, { pages: [0], perPage: 5000 }).duration).toBe(12000)
    // a picture with Living Photo but no clock plays at the default period
    const bare = livingPictureDocument(source, photo({ animation: undefined }))
    const steps = (bare.pages[0]!.elements[0] as ImageElement).animation!
    expect(steps).toMatchObject({ effect: 'living-photo', trigger: 'loop', duration: 15000 })
    // the source document is left as it was
    expect(source.pages[0]!.elements).toHaveLength(2)
  })
})
