// SPDX-License-Identifier: Apache-2.0
// The 3D model ops of the design catalog (docs/spec/scene3d-embed.md, AI and outside agents).
import { describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import { serializeDoc } from '../export/gladoffice-file'
import { editor } from '../store/editorStore.svelte'
import type { Model3dElement } from '../types'
import { createDocument } from '../utils/factory'
import { fitCamera, isPosterStale } from '../model3d/camera'
import {
  applyDesignOps,
  describeDesign,
  designOpCatalogBody,
  DESIGN_ELEMENT_FIELDS,
} from './design-ops'
import { createArtboardAgentSurface } from './surface'

/** a GLB whose JSON names a 2 m cube at x = 3 */
function glb(extra: Record<string, unknown> = {}): string {
  let text = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ translation: [3, 0, 0], mesh: 0 }],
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
  return `data:model/gltf-binary;base64,${toBase64(out)}`
}
const SRC = glb()

function deck() {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  return doc
}

describe('3D model ops', () => {
  it('addModel3d adds a framed 3D model and undoes with the batch', async () => {
    editor.loadDoc(deck())
    const before = serializeDoc(editor.doc)
    const agent = createArtboardAgentSurface()
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const ops = [
      { op: 'addModel3d', page: 0, src: SRC, id: 'cube' },
      { op: 'setModel3dCamera', id: 'cube', view: 'front' },
    ]
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input: { ops } } }),
    )
    expect(result.isError).toBeFalsy()
    value(await agent.endRun({ runId: 'r' }))
    const el = editor.documentNow.pages[0]!.elements[0] as Model3dElement
    expect(el).toMatchObject({ id: 'cube', type: 'model3d', src: SRC, width: 640, height: 480 })
    expect(el).toMatchObject({ x: (1920 - 640) / 2, y: (1080 - 480) / 2 })
    expect(el.bounds.center).toEqual([3, 0, 0])
    expect(el.camera).toEqual(fitCamera(el.bounds, 4 / 3, 'front'))
    // the editor draws its poster when it shows it
    expect(isPosterStale(el)).toBe(true)
    // design read names the model by its size, and its camera
    const read = describeDesign(editor.documentNow).pages[0]!.elements[0]!
    expect(read.src).toMatch(/^model\/gltf-binary data URL \(\d+ KB\)$/)
    expect(read.camera).toEqual(el.camera)
    value(await agent.undoRun({ runId: 'r' }))
    expect(serializeDoc(editor.documentNow)).toBe(before)
    agent.dispose()
    // the catalog lists both with the elements, and the guide says how a 3D model is changed
    const elements = designOpCatalogBody().groups.find((g) => g.name === 'elements')!
    expect(elements.ops).toEqual(expect.arrayContaining(['addModel3d', 'setModel3dCamera']))
    expect(DESIGN_ELEMENT_FIELDS.join('\n')).toContain('setModel3dCamera')
  })

  it('setModel3dCamera sets a view and numbers and marks the poster stale', () => {
    const added = applyDesignOps(deck(), [
      { op: 'addModel3d', page: 0, src: SRC, id: 'm', width: 400, height: 400 },
    ])
    if ('failure' in added) throw new Error(added.failure.error)
    const doc = added.doc
    const el = doc.pages[0]!.elements[0] as Model3dElement
    el.poster = 'data:image/png;base64,AAAA'
    const done = applyDesignOps(doc, [
      { op: 'setModel3dCamera', id: 'm', view: 'top', azimuth: 200, fov: 30 },
    ])
    if ('failure' in done) throw new Error(done.failure.error)
    const after = done.doc.pages[0]!.elements[0] as Model3dElement
    const top = fitCamera(el.bounds, 1, 'top')
    expect(after.camera).toEqual({ ...top, azimuth: -160, fov: 30 })
    expect(isPosterStale(after)).toBe(true)
    // only a 3D model takes it; a range is checked
    const bad = applyDesignOps(done.doc, [{ op: 'setModel3dCamera', id: 'm', elevation: 95 }])
    expect('failure' in bad && bad.failure.index).toBe(0)
  })

  it("setModel3dCamera sets and clears a 3D clip's turn", () => {
    const added = applyDesignOps(deck(), [
      { op: 'addModel3d', page: 0, src: SRC, id: 'm' },
      { op: 'setModel3dCamera', id: 'm', turn: 30 },
    ])
    if ('failure' in added) throw new Error(added.failure.error)
    const el = added.doc.pages[0]!.elements[0] as Model3dElement
    expect(el.turn).toBe(30)
    // a camera change without turn keeps it; 0 clears it; past 360 is refused
    const kept = applyDesignOps(added.doc, [{ op: 'setModel3dCamera', id: 'm', fov: 30 }])
    if ('failure' in kept) throw new Error(kept.failure.error)
    expect((kept.doc.pages[0]!.elements[0] as Model3dElement).turn).toBe(30)
    const cleared = applyDesignOps(kept.doc, [{ op: 'setModel3dCamera', id: 'm', turn: 0 }])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect((cleared.doc.pages[0]!.elements[0] as Model3dElement).turn).toBeUndefined()
    const bad = applyDesignOps(kept.doc, [{ op: 'setModel3dCamera', id: 'm', turn: 400 }])
    expect('failure' in bad && bad.failure.index).toBe(0)
  })

  it('setModel3dInteractive turns Interactive on the web and Turn by itself on and off', () => {
    const added = applyDesignOps(deck(), [
      { op: 'addModel3d', page: 0, src: SRC, id: 'm' },
      { op: 'setModel3dInteractive', id: 'm', interactive: true, autoRotate: true },
    ])
    if ('failure' in added) throw new Error(added.failure.error)
    expect(added.doc.pages[0]!.elements[0]).toMatchObject({ interactive: true, autoRotate: true })
    // a change of interactive alone keeps Turn by itself; off drops both
    const kept = applyDesignOps(added.doc, [
      { op: 'setModel3dInteractive', id: 'm', interactive: true },
    ])
    if ('failure' in kept) throw new Error(kept.failure.error)
    expect(kept.doc.pages[0]!.elements[0]).toMatchObject({ autoRotate: true })
    const off = applyDesignOps(kept.doc, [
      { op: 'setModel3dInteractive', id: 'm', interactive: false, autoRotate: true },
    ])
    if ('failure' in off) throw new Error(off.failure.error)
    const el = off.doc.pages[0]!.elements[0] as Model3dElement
    expect(el.interactive).toBeUndefined()
    expect(el.autoRotate).toBeUndefined()
    // only a 3D model takes it, and the guide names it
    const text = applyDesignOps({ ...deck(), pages: [{ ...deck().pages[0]!, elements: [] }] }, [
      { op: 'setModel3dInteractive', id: 'nothing', interactive: true },
    ])
    expect('failure' in text && text.failure.index).toBe(0)
    expect(DESIGN_ELEMENT_FIELDS.join('\n')).toContain('setModel3dInteractive')
    const elements = designOpCatalogBody().groups.find((g) => g.name === 'elements')!
    expect(elements.ops).toContain('setModel3dInteractive')
  })

  it('addModel3d refuses a src that is not a GLB', () => {
    for (const src of [
      'https://example.com/a.glb',
      'data:model/gltf-binary;base64,AAAA',
      // a GLB that would fetch a picture from outside it (security review 2026-11-13)
      glb({ images: [{ uri: 'https://evil.example/t.png' }] }),
    ]) {
      const result = applyDesignOps(deck(), [{ op: 'addModel3d', page: 0, src }])
      expect('failure' in result && result.failure.error).toMatch(/^src: not a GLB/)
    }
  })

  it('addModel3d refuses what is not a GLB and says what it takes', () => {
    // an unresolved library id and a glTF text file, as an outside agent first tries them
    for (const src of ['model:kenney-car-race', 'data:model/gltf+json;base64,e30=']) {
      const result = applyDesignOps(deck(), [{ op: 'addModel3d', page: 0, src }])
      const error = 'failure' in result ? result.failure.error : ''
      expect(error).toContain('GLB (binary glTF)')
      expect(error).toContain('model:<id>')
      expect(error).toContain('.glb file')
    }
  })

  it('the in-app agent reads a library model before the batch', async () => {
    const { inlineLibraryModelOps, namesLibraryModel } = await import('./model3d-library')
    const ops = [{ op: 'addModel3d', page: 0, src: 'model:kenney-car-race', id: 'car' }]
    expect(namesLibraryModel(ops)).toBe(true)
    const bytes = Uint8Array.from(atob(SRC.split(',')[1]!), (c) => c.charCodeAt(0))
    const asked: string[] = []
    const fake = (async (url: string) => {
      asked.push(url)
      return new Response(bytes)
    }) as unknown as typeof fetch
    const [op] = (await inlineLibraryModelOps(ops, fake)) as { src: string }[]
    expect(asked[0]).toMatch(/models\/kenney-car-race\.glb$/)
    expect(op!.src).toBe(SRC)
    const done = applyDesignOps(deck(), [{ ...ops[0]!, src: op!.src }])
    expect(done).not.toHaveProperty('failure')
  })

  it("design read shows a 3D model's turn", () => {
    const added = applyDesignOps(deck(), [
      { op: 'addModel3d', page: 0, src: SRC, id: 'm' },
      { op: 'setModel3dCamera', id: 'm', turn: 40 },
    ])
    if ('failure' in added) throw new Error(added.failure.error)
    expect(JSON.stringify(describeDesign(added.doc))).toContain('"turn":40')
  })
})
