// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Edit in 3D editor (docs/spec/scene3d-embed.md, Insert and properties): the element's GLB
// in a linked tab, as Edit picture's linked tab, whose Save puts the new GLB back.
import { beforeEach, expect, it, vi } from 'vitest'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import type { Model3dElement } from '../types'
import { createModel3d, posterKey } from './camera'
import { openLinkedModel3d } from './linked'

/** a GLB whose one mesh spans `min` to `max` */
function glb(min: number[], max: number[]): Uint8Array {
  let text = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ min, max, count: 8, type: 'VEC3', componentType: 5126 }],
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
const SMALL = glb([-1, -1, -1], [1, 1, 1])
const BIG = glb([-4, -4, -4], [4, 4, 4])
const src = (bytes: Uint8Array) => `data:model/gltf-binary;base64,${toBase64(bytes)}`

function model(): Model3dElement {
  const el = createModel3d({
    src: src(SMALL),
    bounds: { center: [0, 0, 0], radius: Math.sqrt(3) },
    width: 400,
    height: 300,
    poster: 'data:image/png;base64,iVBORw0KGgo=',
    name: 'Teapot',
  })
  el.camera = { ...el.camera, azimuth: 70, elevation: 10 }
  el.posterOf = posterKey(el)
  return el
}

function open(id: string) {
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  openLinkedModel3d((file, link) => void opened.push({ file, link }), id)
  expect(opened).toHaveLength(1)
  return opened[0]!
}

const current = (id: string) => findElement(editor.doc.pages[0]!, id) as Model3dElement

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})

it('Edit in 3D editor opens the GLB in a linked tab whose Save puts the new GLB back in one undo step', async () => {
  const el = model()
  editor.addElements([el])
  const { file, link } = open(el.id)
  expect(file).toMatchObject({ name: 'Teapot.glb', mimeType: 'model/gltf-binary' })
  expect([...file.bytes]).toEqual([...SMALL])
  expect(link.label).toBe('Teapot.glb')

  // the host was edited meanwhile: the element keeps its frame and camera
  editor.updateElements([el.id], { x: 77 })
  const steps = editor.past.length
  expect(await link.save({ ...file, bytes: BIG })).toBe('saved')
  expect(editor.past.length).toBe(steps + 1)
  const now = current(el.id)
  expect(now.src).toBe(src(BIG))
  expect(now.x).toBe(77)
  expect(now.camera).toEqual(el.camera)
  expect(now.bounds.radius).toBeCloseTo(Math.sqrt(48))
  // the poster is drawn again from the kept camera
  expect(now.poster).toBeUndefined()
  expect(now.posterOf).toBeUndefined()

  editor.undo()
  expect(current(el.id).src).toBe(src(SMALL))
  expect(current(el.id).poster).toBe(el.poster)
})

it('a linked 3D model that is gone answers gone, and a file that is not a GLB changes nothing', async () => {
  const el = model()
  editor.addElements([el])
  const { file, link } = open(el.id)
  const steps = editor.past.length
  expect(await link.save({ ...file, bytes: new Uint8Array([1, 2, 3]) })).toBe('saved')
  expect(editor.past.length).toBe(steps)
  expect(current(el.id).src).toBe(el.src)

  editor.deleteElements([el.id])
  expect(await link.save({ ...file, bytes: BIG })).toBe('gone')
  // undoing the deletion makes Save work again (the link is to the id)
  editor.undo()
  expect(await link.save({ ...file, bytes: BIG })).toBe('saved')
  expect(current(el.id).src).toBe(src(BIG))
  // nothing is opened for an element that is not a 3D model
  const opened = vi.fn()
  openLinkedModel3d(opened, 'nothing')
  expect(opened).not.toHaveBeenCalled()
})
