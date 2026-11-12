// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video's 3D clips in its HyperFrames export (docs/spec/video.md, 12): the viewer and the
// GLB join the zip only for a moving 3D model, its clock local to its clip.
import { describe, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { toBase64 } from '@gladoffice/platform/base64'
import type { ArtboardDocument, CanvasElement } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { createModel3d, posterKey } from '../../model3d/camera'
import { renderPageMarkup } from '../html/render'
import { withLiveModelClips } from './index'
import { writeComposition, zipComposition } from './write'

vi.mock('../../model3d/site/asset', () => ({ viewerScript: async () => '/* GD-VIEWER */' }))

function glb(animated: boolean): string {
  let text = JSON.stringify({
    asset: { version: '2.0' },
    ...(animated ? { animations: [{ channels: [], samplers: [] }] } : {}),
  })
  while (text.length % 4) text += ' '
  const body = new TextEncoder().encode(text)
  const out = new Uint8Array(20 + body.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, body.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(body, 20)
  return `data:model/gltf-binary;base64,${toBase64(out)}`
}

const model = (id: string, animated: boolean, over: object = {}): CanvasElement => {
  const el = createModel3d({
    src: glb(animated),
    bounds: { center: [0, 0, 0], radius: 1 },
    width: 320,
    height: 240,
    poster: 'data:image/png;base64,iVBORw0KGgo=',
  })
  el.posterOf = posterKey(el)
  return { ...el, id, ...over } as CanvasElement
}

const video = (elements: CanvasElement[]): ArtboardDocument => ({
  ...createDocument({ width: 640, height: 360 }),
  kind: 'video',
  pages: [{ ...createPage(), elements, advanceAfter: 3000 }],
})

async function zipOf(doc: ArtboardDocument) {
  const c = writeComposition(doc, {
    scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
  })
  await withLiveModelClips(doc, c)
  return { html: c.html, zip: unzipSync(zipComposition(c)) }
}

describe('3D clips in the HyperFrames export', () => {
  it('the HyperFrames export carries the viewer and the GLB only for a moving 3D model', async () => {
    const live = await zipOf(video([model('m', true, { time: { start: 1000 } })]))
    const page = new DOMParser().parseFromString(live.html, 'text/html')
    const box = page.querySelector('[data-el-id="m"] .artboard-model3d') as HTMLElement
    expect(box.dataset.model3dSrc).toBe('media/model-1.glb')
    expect(box.dataset.model3dClip).toBe('')
    // inside its own clip, HyperFrames seeks the clock at the clip's time: no delay
    expect(box.style.animation).toContain('linear 0ms 1 both')
    expect(box.closest('[data-start]')).not.toBeNull()
    expect(page.querySelector('script[type="module"]')!.getAttribute('src')).toBe(
      'js/model-viewer.js',
    )
    expect(live.zip['media/model-1.glb']).toBeDefined()
    expect(strFromU8(live.zip['js/model-viewer.js']!)).toContain('GD-VIEWER')
    // a still model keeps the export as it was: no script, no GLB
    const still = await zipOf(video([model('s', false)]))
    expect(still.html).not.toContain('<script')
    expect(Object.keys(still.zip).some((p) => p.endsWith('.glb') || p.startsWith('js/'))).toBe(
      false,
    )
  })
})
