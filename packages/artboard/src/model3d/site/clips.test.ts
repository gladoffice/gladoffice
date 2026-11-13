// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video's 3D clips in its HTML export (docs/spec/video.md, 12): live on the scene's clock,
// the viewer and GLB only when a model moves.
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { toBase64 } from '@gladoffice/platform/base64'
import { createDocument } from '../../utils/factory'
import { exportHtml } from '../../export/html/bundle'
import type { ArtboardDocument, CanvasElement, Model3dElement } from '../../types'
import { createModel3d, posterKey } from '../camera'
import { CLOCK, movingClips, withModelClips } from './clips'

vi.mock('./asset', () => ({ viewerScript: async () => '/* GD-VIEWER </script> */' }))

/** a GLB of a JSON chunk; `animated` gives it an animation */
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

function model(id: string, src: string, over: Partial<Model3dElement> = {}): Model3dElement {
  const el = createModel3d({
    src,
    bounds: { center: [0, 0, 0], radius: 1 },
    width: 320,
    height: 240,
    poster: 'data:image/png;base64,iVBORw0KGgo=',
    name: id,
  })
  el.posterOf = posterKey(el)
  return { ...el, id, ...over }
}

function video(elements: CanvasElement[]): ArtboardDocument {
  const doc = createDocument({ width: 640, height: 360 })
  doc.kind = 'video'
  doc.pages[0]!.elements = elements
  return doc
}

describe('3D clips in the HTML export', () => {
  it("a moving 3D model plays in the HTML export on the scene's clock and a still one stays its poster", async () => {
    const turning = model('turning', glb(false), { turn: 30, time: { start: 1500 } as never })
    const animated = model('animated', glb(true))
    const still = model('still', glb(false))
    const group = {
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 640,
      height: 360,
      rotation: 0,
      opacity: 1,
      time: { start: 800 },
      children: [animated],
    } as CanvasElement
    const doc = video([turning, group, still])
    // the clocks: its own time, else its group's
    expect(movingClips(doc)[0]!.map((c) => [c.el.id, c.clock])).toEqual([
      ['turning', 1500],
      ['animated', 800],
    ])
    // the single file: the viewer inlined, the GLB its data URL, a clock per moving model
    const single = await (await exportHtml(doc, 'video', { format: 'single' })).text()
    const page = new DOMParser().parseFromString(single, 'text/html')
    const box = (id: string) =>
      page.querySelector(`[data-el-id="${id}"] .artboard-model3d`) as HTMLElement
    expect(box('turning').dataset.model3dClip).toBe('')
    expect(box('turning').dataset.model3dSrc).toBe(turning.src)
    expect(JSON.parse(box('turning').dataset.model3dView!)).toMatchObject({ turn: 30 })
    expect(box('turning').style.animation).toContain(`${CLOCK} 600000ms linear 1500ms 1 both`)
    expect(box('animated').style.animation).toContain('800ms')
    expect(box('still').dataset.model3dSrc).toBeUndefined()
    // the poster stays in the box
    expect(box('turning').querySelector('img')).not.toBeNull()
    expect(single).toContain(`@keyframes ${CLOCK}`)
    expect(single).toContain('/* GD-VIEWER <\\/script> */')
    // the folder: the viewer and one GLB per source as files
    const zip = unzipSync(
      new Uint8Array(await (await exportHtml(doc, 'video', { format: 'folder' })).arrayBuffer()),
    )
    expect(Object.keys(zip).filter((p) => p.endsWith('.glb'))).toHaveLength(2)
    expect(strFromU8(zip['js/model-viewer.js']!)).toContain('GD-VIEWER')
    expect(strFromU8(zip['index.html']!)).toContain('src="js/model-viewer.js"')
    // a video without a moving 3D model carries none of it
    const plain = await (await exportHtml(video([still]), 'video', { format: 'single' })).text()
    expect(plain).not.toContain(CLOCK)
    expect(plain).not.toContain('GD-VIEWER')
  })

  it('a page without the clip is left as it is', () => {
    const el = model('animated', glb(true))
    expect(
      withModelClips('<html><head></head><body></body></html>', [{ el, clock: 0 }], {
        src: () => 'x.glb',
        delay: () => 0,
        script: { src: 'js/model-viewer.js' },
      }),
    ).toBeNull()
  })
})
