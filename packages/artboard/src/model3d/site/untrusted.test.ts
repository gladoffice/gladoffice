// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A 3D model from someone else's .glad on an exported website (docs/spec/quality.md,
// Security: exports): its name, camera and GLB cannot add script, markup or a remote load.
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { toBase64 } from '@gladoffice/platform/base64'
import { createDocument } from '../../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../../export/gladoffice-file'
import { exportHtml } from '../../export/html/bundle'
import type { Model3dElement } from '../../types'
import { createModel3d, posterKey } from '../camera'

vi.mock('./asset', () => ({ viewerScript: async () => '/* the viewer */' }))

const EVIL = '<script>alert(1)</script><img src=x onerror=alert(2)>" onmouseover="alert(7)'

/** a GLB with one mesh and the extra glTF JSON given */
function glb(extra: Record<string, unknown> = {}): Uint8Array {
  let text = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ min: [-1, -1, -1], max: [1, 1, 1], count: 8, type: 'VEC3', componentType: 5126 }],
    ...extra,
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
  return out
}

function hostileFile(bytes: Uint8Array, over: Record<string, unknown> = {}): string {
  const el = createModel3d({
    src: `data:model/gltf-binary;base64,${toBase64(bytes)}`,
    bounds: { center: [0, 0, 0], radius: 2 },
    width: 400,
    height: 300,
    poster: 'data:image/png;base64,iVBORw0KGgo=',
    name: `Teapot ${EVIL}`,
  })
  el.posterOf = posterKey(el)
  el.interactive = true
  const doc = createDocument({ width: 1200, height: 800 })
  doc.kind = 'site'
  doc.pages[0]!.elements = [{ ...el, ...over } as Model3dElement]
  return serializeDoc(doc)
}

describe('a 3D model from someone else’s document', () => {
  for (const [what, extra] of [
    ['picture', { images: [{ uri: 'https://evil.example/t.png' }] }],
    ['buffer', { buffers: [{ uri: '//evil.example/b.bin', byteLength: 4 }] }],
    ['relative file', { buffers: [{ uri: '../../secret.bin', byteLength: 4 }] }],
  ] as const)
    it(`whose GLB names a ${what} outside the file is refused`, () => {
      expect(() => parseGladOfficeFile(hostileFile(glb(extra)))).toThrow(
        /never loads a remote address/,
      )
    })

  it('whose GLB carries its pictures inside it is read', () => {
    const inside = glb({ images: [{ uri: 'data:image/png;base64,iVBORw0KGgo=' }] })
    expect(() => parseGladOfficeFile(hostileFile(inside))).not.toThrow()
  })

  it('whose camera holds anything but numbers is refused', () => {
    const camera = {
      azimuth: '1"><script>alert(5)</script>',
      elevation: 0,
      distance: 3,
      fov: 45,
      target: [0, 0, 0],
    }
    expect(() => parseGladOfficeFile(hostileFile(glb(), { camera }))).toThrow(/camera/)
  })

  it('on an exported website adds no script, handler or markup from its name', async () => {
    for (const bytes of [glb(), glb({ extensionsUsed: ['KHR_draco_mesh_compression'] })]) {
      const doc = parseGladOfficeFile(hostileFile(bytes))
      const zip = unzipSync(
        new Uint8Array(await (await exportHtml(doc, 'site', { format: 'folder' })).arrayBuffer()),
      )
      const page = new DOMParser().parseFromString(strFromU8(zip['index.html']!), 'text/html')
      for (const el of page.querySelectorAll('*'))
        for (const a of el.attributes) expect(a.name).not.toMatch(/^on/i)
      for (const s of page.querySelectorAll('script')) expect(s.textContent).not.toMatch(/alert\(/)
      const view = page.querySelector('[data-model3d-view]')?.getAttribute('data-model3d-view')
      if (view) {
        const { camera } = JSON.parse(view) as { camera: Record<string, unknown> }
        for (const k of ['azimuth', 'elevation', 'distance', 'fov'])
          expect(typeof camera[k]).toBe('number')
      }
      expect(strFromU8(zip['README.md']!)).not.toMatch(/<script|<img/)
    }
  })
})
