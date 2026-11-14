// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The 3D clips on the preview stage (docs/spec/video.md, 12), with a fake core clip.
import { describe, expect, it } from 'vitest'
import { toBase64 } from '@gladoffice/platform/base64'
import type { ClipRequest, ModelClip } from '@gladoffice/scene3d-core/embed/clip'
import { createModel3d } from '../../model3d/camera'
import { createDocument, createPage } from '../../utils/factory'
import type { Model3dElement, Page } from '../../types'
import { model3dClip } from '../../export/video/model3d'
import { splitLayers } from '../../export/video/split'
import { planVideo } from '../../export/video/plan'
import { movingClips } from '../../model3d/site/clips'
import { stageModels } from './stage-model3d'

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

const model = (id: string, src: string, over: Partial<Model3dElement> = {}): Model3dElement => ({
  ...createModel3d({ src, bounds: { center: [0, 0, 0], radius: 1 }, width: 200, height: 100 }),
  id,
  ...over,
})

/** a fake core: each clip draws on one canvas and records its seconds */
function fakeCore() {
  const requests: ClipRequest[] = []
  const seconds: number[] = []
  let disposed = 0
  const open = async (request: ClipRequest): Promise<ModelClip> => {
    requests.push(request)
    const canvas = document.createElement('canvas')
    return {
      loop: 1,
      width: request.width,
      height: request.height,
      pose: () => {
        throw new Error('not used')
      },
      frame(s) {
        seconds.push(s)
        return canvas
      },
      dispose: () => disposed++,
    }
  }
  return { open, requests, seconds, disposed: () => disposed }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('3D clips on the preview stage', () => {
  it("the preview stage draws a moving 3D model's frame at the stage's time over its poster", async () => {
    const animated = model('m', glb({ asset: { version: '2.0' }, animations: [{}] }), {
      time: { start: 500 },
    })
    const still = model('s', glb({ asset: { version: '2.0' } }))
    const page: Page = { ...createPage(), elements: [animated, still] }
    const root = document.createElement('div')
    for (const id of ['m', 's']) {
      const node = root.appendChild(document.createElement('div'))
      node.setAttribute('data-el-id', id)
      node.appendChild(document.createElement('img'))
    }
    const core = fakeCore()
    const models = stageModels(core.open)
    models.sync(root, page, 1500, 0.5)
    await tick()
    // only the moving model opens, at its size on the stage
    expect(core.requests).toHaveLength(1)
    expect(core.requests[0]).toMatchObject({ camera: animated.camera, width: 100, height: 50 })
    const canvas = root.querySelector('[data-el-id="m"] canvas[data-model3d-clip]')
    expect(canvas).not.toBeNull()
    expect(root.querySelector('[data-el-id="m"] img')).not.toBeNull()
    expect(root.querySelector('[data-el-id="s"] canvas')).toBeNull()
    // seconds on its clock, which starts at 500 ms
    expect(core.seconds.at(-1)).toBe(1)
    models.sync(root, page, 2250, 0.5)
    expect(core.seconds.at(-1)).toBe(1.75)
    expect(core.requests).toHaveLength(1)
    // a resize opens it again at the new size; closing lets it go and takes the canvas away
    models.sync(root, page, 2250, 1)
    await tick()
    expect(core.requests.at(-1)).toMatchObject({ width: 200, height: 100 })
    expect(core.disposed()).toBe(1)
    models.close()
    expect(core.disposed()).toBe(2)
    expect(root.querySelector('canvas')).toBeNull()
  })

  it("every export follows a 3D clip's turn speed", async () => {
    const still = glb({ asset: { version: '2.0' } })
    const turning = model('t', still, { turn: 45 })
    const resting = model('r', still)
    const page: Page = { ...createPage(), elements: [turning, resting], advanceAfter: 2000 }
    // the preview: the turning model opens with its turn, the resting one stays its poster
    const root = document.createElement('div')
    for (const id of ['t', 'r']) {
      const node = root.appendChild(document.createElement('div'))
      node.setAttribute('data-el-id', id)
    }
    const core = fakeCore()
    stageModels(core.open).sync(root, page, 0, 1)
    await tick()
    expect(core.requests.map((r) => r.turn)).toEqual([45])
    // MP4, WebM and GIF: a layer of its own, drawn with its turn
    const doc = {
      ...createDocument({ width: 640, height: 360 }),
      kind: 'video' as const,
      pages: [page],
    }
    const plan = planVideo(doc, { pages: [0], perPage: 2000 })
    const p = plan.pages[0]!
    const { meta } = splitLayers(page, 640, 360, p.timeline, p.clicks, true)
    expect(meta.layers.filter((l) => l.media).map((l) => l.media)).toEqual(['t'])
    expect(model3dClip(turning, 1).turn).toBe(45)
    // HTML and HyperFrames: only the turning model plays live, with its turn
    expect(movingClips(doc)[0]!.map((c) => c.el.id)).toEqual(['t'])
  })
})
