// SPDX-License-Identifier: Apache-2.0
// Light fields in the video export (docs/spec/video.md, 14, Video export): a layer of its own
// with its clock, its clip entry and its frames drawn at the seconds on its clock. The drawing
// is a fake here (it is tested in lightfield/draw.test.ts); Node has an OffscreenCanvas stand-in.
import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  drawn: [] as { ms: number; width: number; height: number; samples?: unknown }[],
  framed: [] as (number | null)[],
}))
vi.mock('../../lightfield/draw', () => ({
  drawField: (
    _ctx: unknown,
    _field: unknown,
    ms: number,
    width: number,
    height: number,
    _make: unknown,
    samples?: unknown,
  ) => {
    state.drawn.push({ ms, width, height, ...(samples ? { samples } : {}) })
  },
}))
vi.mock('./draw', () => ({
  drawFrame: (
    _ctx: unknown,
    scene: { page: number }[],
    page: (i: number) => { clips?: Map<string, unknown> },
  ) => {
    const clip = page(scene[0]!.page).clips?.get('f')
    state.framed.push(clip === undefined ? -1 : clip === null ? null : state.drawn.at(-1)!.ms)
  },
}))

import type { ArtboardDocument, CanvasElement, LightFieldElement, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { lightFieldClip, lightFieldReader, needsSamples } from '../../lightfield/clip'
import { planVideo } from './plan'
import { splitLayers } from './split'
import { sampleAt } from './scene'
import { runFrames, type PageSource } from './run'
import type { CapturedPage } from './layers'

const field = (over: Partial<LightFieldElement> = {}): LightFieldElement => ({
  id: 'f',
  type: 'lightfield',
  x: 0,
  y: 0,
  width: 640,
  height: 360,
  rotation: 0,
  opacity: 1,
  field: {
    layers: [{ kind: 'strands', form: 'ribbon' }],
    keys: {
      'layers.0.reveal': [
        { at: 0, value: 0 },
        { at: 1000, value: 1 },
      ],
    },
  },
  ...over,
})

function video(elements: CanvasElement[]): ArtboardDocument {
  const page: Page = { ...createPage(), elements: [createShape(), ...elements], advanceAfter: 2000 }
  return { ...createDocument({ width: 640, height: 360 }), kind: 'video', pages: [page] }
}

const layersOf = (doc: ArtboardDocument, isVideo = true) => {
  const plan = planVideo(doc, { pages: [0], perPage: 2000 })
  const p = plan.pages[0]!
  return { plan, meta: splitLayers(doc.pages[0]!, 640, 360, p.timeline, p.clicks, isVideo).meta }
}

/** an OffscreenCanvas stand-in with a 2D context (Node has none) */
class FakeOffscreen {
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return {}
  }
}

describe('light fields in the video export', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('a light field in a video is a layer of its own with its clock', () => {
    const doc = video([field({ time: { start: 500 } }), createShape()])
    const { plan, meta } = layersOf(doc)
    expect(meta.layers.filter((l) => l.media)).toEqual([
      expect.objectContaining({ media: 'f', clock: 500 }),
    ])
    expect(meta.targets.f).toMatchObject({ w: 640, h: 360 })
    // the shapes under and over it are layers of their own
    expect(meta.layers.length).toBeGreaterThanOrEqual(3)
    // the seconds on its clock at a moment of the scene, none before its clock starts
    const opOf = (local: number) =>
      sampleAt(plan, 0, { meta }, local).ops.find((o) => meta.layers[o.layer]?.media === 'f')
    expect(opOf(1500)?.clip).toBe(1)
    expect(opOf(200)?.clip).toBeUndefined()
    // in a group, its clock starts with the group's time
    const group: CanvasElement = {
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 640,
      height: 360,
      rotation: 0,
      opacity: 1,
      time: { start: 300 },
      children: [field()],
    }
    expect(layersOf(video([group])).meta.layers.find((l) => l.media)?.clock).toBe(300)
  })

  it('a light field in a deck stays in its layer', () => {
    expect(layersOf(video([field()]), false).meta.layers.some((l) => l.media)).toBe(false)
  })

  it("a light field's clip is its field at the output size, drawn at the seconds on its clock", async () => {
    const el = field({ width: 320, height: 180 })
    const clip = lightFieldClip(el, 2)
    expect(clip).toEqual({ field: el.field, width: 640, height: 360 })
    // a plain copy that a worker can take
    expect(clip.field).not.toBe(el.field)
    expect(structuredClone(clip)).toEqual(clip)
    expect(lightFieldClip({ ...el, width: 8000 }, 1).width).toBe(4096)

    vi.stubGlobal('OffscreenCanvas', FakeOffscreen)
    state.drawn = []
    const reader = lightFieldReader(clip)
    const a = await reader.frame(0.5)
    const b = await reader.frame(1.25)
    expect(a).toBe(b)
    expect(a).toBeInstanceOf(FakeOffscreen)
    expect(state.drawn).toEqual([
      { ms: 500, width: 640, height: 360 },
      { ms: 1250, width: 640, height: 360 },
    ])
    reader.close()
  })

  it("a light field's targets are sampled on the page and cross to the worker as points", async () => {
    const el = field()
    expect(needsSamples(el.field)).toBe(false)
    const targeted = field({
      field: { layers: [{ kind: 'dust', count: 2, from: { text: 'OLD' }, to: { text: 'NEW' } }] },
    })
    expect(needsSamples(targeted.field)).toBe(true)
    const clip = { ...lightFieldClip(targeted, 1), samples: { k: new Float32Array([1, 2, 3, 4]) } }
    // a typed array survives the trip to the worker
    expect(structuredClone(clip)).toEqual(clip)
    vi.stubGlobal('OffscreenCanvas', FakeOffscreen)
    state.drawn = []
    const reader = lightFieldReader(clip)
    await reader.frame(0.25)
    expect(state.drawn[0]!.samples).toBe(clip.samples)
    reader.close()
  })

  it('the frame loop draws a light field at its clock', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeOffscreen)
    const el = field({ time: { start: 500 } })
    const doc = video([el])
    const { plan, meta } = layersOf(doc)
    const source: PageSource = {
      async page() {
        return {
          meta,
          layers: [],
          clips: [{ id: 'f', blob: new Blob(), loop: false, lightfield: lightFieldClip(el, 0.5) }],
        } as unknown as CapturedPage
      },
      async sample() {
        return null
      },
      release() {},
    }
    const getContext = () => ({ filter: 'none' })
    const canvas = { width: 320, height: 180, getContext } as unknown as OffscreenCanvas
    const sink = {
      add: async () => {},
      finish: async () => ({ blob: new Blob(), ext: 'webm' }),
      cancel: async () => {},
    }
    state.drawn = []
    state.framed = []
    const notes: string[] = []
    await runFrames(
      { plan, fps: 4, width: 320, height: 180, placements: [] },
      source,
      canvas,
      sink,
      {
        onProgress() {},
        onNote: (n) => notes.push(n),
      },
    )
    // frames every 250 ms: none before 500 ms, then the ms on its clock
    expect(state.framed.slice(0, 5)).toEqual([-1, -1, 0, 250, 500])
    expect(state.drawn[0]).toMatchObject({ width: 320, height: 180 })
    expect(notes).toEqual([])
  })
})
