// SPDX-License-Identifier: Apache-2.0
// 3D clips in the video export (docs/spec/video.md, 12): which 3D models are clips of their
// own, the seconds on their clock, and the frame loop drawing core's frame or the poster.
// Core's `./embed/clip` is a fake here: Node has no WebGL.
import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  drawn: [] as (number | null)[],
  opened: [] as { width: number; height: number; turn?: number }[],
  fail: false,
  disposed: 0,
}))
vi.mock('./draw', () => ({
  drawFrame: (
    _ctx: unknown,
    scene: { page: number }[],
    page: (i: number) => { clips?: Map<string, { seconds: number } | null> },
  ) => {
    const clip = page(scene[0]!.page).clips?.get('m')
    state.drawn.push(clip === undefined ? -1 : clip === null ? null : clip.seconds)
  },
}))
vi.mock('@gladoffice/scene3d-core/embed/clip', () => ({
  openModelClip: async (request: { width: number; height: number; turn?: number }) => {
    if (state.fail) throw new Error('This browser cannot render 3D (no WebGL)')
    state.opened.push({ width: request.width, height: request.height, turn: request.turn })
    return {
      frame: (seconds: number) => ({ width: request.width, height: request.height, seconds }),
      dispose: () => state.disposed++,
    }
  },
}))

import { toBase64 } from '@gladoffice/platform/base64'
import type { ArtboardDocument, CanvasElement, Model3dElement, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { createModel3d } from '../../model3d/camera'
import { planVideo } from './plan'
import { splitLayers } from './split'
import { sampleAt } from './scene'
import { runFrames, type PageSource } from './run'
import type { CapturedPage } from './layers'
import { model3dClip, modelBytes, movingModel } from './model3d'

/** a GLB of a JSON chunk only (enough for the export's checks) */
function glb(json: object): string {
  let text = JSON.stringify(json)
  while (text.length % 4) text += ' '
  const body = new TextEncoder().encode(text)
  const bytes = new Uint8Array(20 + body.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, bytes.length, true)
  view.setUint32(12, body.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  bytes.set(body, 20)
  return `data:model/gltf-binary;base64,${toBase64(bytes)}`
}
const ANIMATED = glb({ asset: { version: '2.0' }, animations: [{ channels: [], samplers: [] }] })
const STILL = glb({ asset: { version: '2.0' } })

function model(src: string, over: Partial<Model3dElement> = {}): Model3dElement {
  return {
    ...createModel3d({ src, bounds: { center: [0, 0, 0], radius: 1 }, width: 320, height: 180 }),
    id: 'm',
    ...over,
  }
}

function video(elements: CanvasElement[]): ArtboardDocument {
  const page: Page = { ...createPage(), elements: [createShape(), ...elements], advanceAfter: 2000 }
  return { ...createDocument({ width: 640, height: 360 }), kind: 'video', pages: [page] }
}

const layersOf = (doc: ArtboardDocument, isVideo = true) => {
  const plan = planVideo(doc, { pages: [0], perPage: 2000 })
  const p = plan.pages[0]!
  return { plan, meta: splitLayers(doc.pages[0]!, 640, 360, p.timeline, p.clicks, isVideo).meta }
}

describe('3D clips in the video export', () => {
  it('a moving 3D model in a video is a layer of its own with its clock', () => {
    const { meta } = layersOf(video([model(ANIMATED, { time: { start: 500 } })]))
    expect(meta.layers.filter((l) => l.media)).toEqual([
      expect.objectContaining({ media: 'm', clock: 500 }),
    ])
    expect(meta.targets.m).toMatchObject({ w: 320, h: 180 })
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
      children: [model(ANIMATED)],
    }
    expect(layersOf(video([group])).meta.layers.find((l) => l.media)?.clock).toBe(300)
    // a still model that turns is a clip too
    const turning = layersOf(video([model(STILL, { turn: 20 })])).meta
    expect(turning.layers.find((l) => l.media)).toMatchObject({ media: 'm', clock: 0 })
  })

  it("a 3D model's GLB is decoded once for the export's checks and its clip", () => {
    const el = model(ANIMATED)
    expect(movingModel(el)).toBe(true)
    const bytes = modelBytes(el)
    expect(bytes).not.toBeNull()
    // the same bytes again, not a second decode
    expect(modelBytes(el)).toBe(bytes)
    // a new source decodes anew
    const still = { ...el, src: STILL }
    expect(modelBytes(still)).not.toBe(bytes)
    expect(movingModel(still)).toBe(false)
  })

  it('a still 3D model and a 3D model in a deck stay in their layer', () => {
    expect(layersOf(video([model(STILL)])).meta.layers.some((l) => l.media)).toBe(false)
    const deck = video([model(ANIMATED)])
    expect(layersOf(deck, false).meta.layers.some((l) => l.media)).toBe(false)
  })

  it("a 3D clip's frame is drawn at its seconds on its clock and its poster before", async () => {
    const el = model(ANIMATED, { time: { start: 500 }, turn: 30 })
    const doc = video([el])
    const { plan, meta } = layersOf(doc)
    const input = { meta, texts: new Map<string, string>() }
    const opOf = (local: number) =>
      sampleAt(plan, 0, input, local).ops.find((o) => meta.layers[o.layer]?.media === 'm')
    expect(opOf(1500)?.clip).toBe(1)
    expect(opOf(1500)?.clipBox).toMatchObject({ w: 320, h: 180 })
    expect(opOf(200)?.clip).toBeUndefined()
    // the element's view at the export's size
    expect(model3dClip(el, 0.5)).toEqual({ camera: el.camera, turn: 30, width: 160, height: 90 })

    state.drawn = []
    state.opened = []
    state.fail = false
    const notes: string[] = []
    await runFrames(...frameJob(doc, el), {
      onProgress() {},
      onNote: (n) => notes.push(n),
    })
    // frames every 250 ms: none before 500 ms, then the seconds on its clock; the last
    // frame shows the scene at its end
    expect(state.drawn).toEqual([-1, -1, 0, 0.25, 0.5, 0.75, 1, 1.499999])
    expect(state.opened).toEqual([{ width: 160, height: 90, turn: 30 }])
    expect(state.disposed).toBeGreaterThan(0)
    expect(notes).toEqual([])
  })

  it('a 3D clip that cannot open draws its poster with the notice', async () => {
    const el = model(ANIMATED)
    state.drawn = []
    state.fail = true
    const notes: string[] = []
    await runFrames(...frameJob(video([el]), el), {
      onProgress() {},
      onNote: (n) => notes.push(n),
    })
    // no frame of its own: the layer's picture (the poster) is drawn
    expect(state.drawn.every((d) => d === null)).toBe(true)
    expect(notes).toContain('poster')
  })
})

/** a frame loop over `doc`'s one scene at 4 frames a second, its pages from a fake source */
function frameJob(doc: ArtboardDocument, el: Model3dElement) {
  const { plan, meta } = layersOf(doc)
  const source: PageSource = {
    async page() {
      return {
        meta,
        layers: [],
        clips: [{ id: 'm', blob: new Blob(['glb']), loop: false, model3d: model3dClip(el, 0.5) }],
      } as unknown as CapturedPage
    },
    async sample() {
      return null
    },
    release() {},
  }
  const canvas = { width: 320, height: 180, getContext: () => ({}) } as unknown as OffscreenCanvas
  const sink = {
    add: async () => {},
    finish: async () => ({ blob: new Blob(), ext: 'webm' }),
    cancel: async () => {},
  }
  const job = { plan, fps: 4, width: 320, height: 180, placements: [], texts: [[]] }
  return [job, source, canvas, sink] as const
}
