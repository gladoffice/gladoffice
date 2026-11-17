// SPDX-License-Identifier: Apache-2.0
// The Picture tab's 3D model views and Replace model (docs/spec/docs-model3d.md, Editor):
// runModel3dCommand sets the camera, draws the poster again and is one undo step.
// jsdom has no WebGL: the file reader and the drawing are injected.
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { fitCamera, posterKeyOf, type Model3dView } from '@gladoffice/scene3d-core/embed'
import type { DocModel3d } from '@gladoffice/docs-core/model3d/picture'
import { runModel3dCommand } from '../src/web-svelte/model3d-actions'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
)
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

/** a GLB holding only its JSON: one mesh whose box is -s..s */
function glb(s = 1): Uint8Array {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ componentType: 5126, count: 3, type: 'VEC3', min: [-s, -s, -s], max: [s, s, s] }],
  })
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '))
  const out = new Uint8Array(20 + text.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, text.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(text, 20)
  return out
}

const REPLACEMENT = { glb: glb(3), bounds: { center: [1, 0, 0], radius: 3 * Math.sqrt(3) } }
vi.mock('@gladoffice/scene3d-core/embed/file', () => ({
  readModelFile: vi.fn(async () => REPLACEMENT),
}))
vi.mock('../src/renderer/model3d-draw', () => ({ drawModel3d: vi.fn(async () => PNG) }))

const editors: Editor[] = []
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
})

const ASPECT = 320 / 240
const BOUNDS = { center: [0, 0, 0] as [number, number, number], radius: Math.sqrt(3) }

function setup(start: Model3dView = 'front') {
  const camera = fitCamera(BOUNDS, ASPECT, start)
  const model: DocModel3d = {
    src: `data:model/gltf-binary;base64,${b64(glb())}`,
    bounds: BOUNDS,
    camera,
    posterOf: posterKeyOf(camera, ASPECT),
  }
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docProtected',
          attrs: {
            blockType: 'image',
            label: 'teapot',
            imageDataUrl: 'data:image/png;base64,b2xk',
            imageWidthPx: 320,
            imageHeightPx: 240,
            model3d: model,
          },
        },
        { type: 'docParagraph' },
      ],
    } as never,
  })
  editors.push(editor)
  const report = vi.fn()
  const ctx = { editor, pos: 0, canEdit: () => true, report }
  return { editor, ctx, report, before: editor.getJSON() }
}

const picture = (editor: Editor) => editor.state.doc.firstChild!.attrs
const modelOf = (editor: Editor) => picture(editor).model3d as DocModel3d

it.each([
  ['reset', 'threeQuarter'],
  ['front', 'front'],
  ['left', 'left'],
  ['top', 'top'],
  ['threeQuarter', 'threeQuarter'],
] as const)(
  '3D model view %s sets the camera, draws the poster and undoes in one step',
  async (command, view: Model3dView) => {
    // start from another view so every command changes something
    const { editor, ctx, report, before } = setup(view === 'front' ? 'top' : 'front')
    await runModel3dCommand(command, ctx)
    expect(report).not.toHaveBeenCalled()
    const expected = fitCamera(BOUNDS, ASPECT, view)
    expect(modelOf(editor).camera).toEqual(expected)
    expect(modelOf(editor).src).toBe(`data:model/gltf-binary;base64,${b64(glb())}`)
    expect(modelOf(editor).posterOf).toBe(posterKeyOf(expected, ASPECT))
    expect(picture(editor).imageDataUrl).toBe(`data:image/png;base64,${b64(PNG)}`)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.getJSON()).toEqual(before)
  },
)

it('3D model views leave a read-only picture alone', async () => {
  const { editor, ctx, before } = setup()
  await runModel3dCommand('top', { ...ctx, canEdit: () => false })
  expect(editor.getJSON()).toEqual(before)
})

it('Replace model puts the picked model in the picture with a fitted camera, in one undo step', async () => {
  const { editor, ctx, report, before } = setup()
  const file = new File([new Uint8Array([1])], 'other.glb')
  await runModel3dCommand('replace', { ...ctx, file: Promise.resolve(file) })
  expect(report).not.toHaveBeenCalled()
  const model = modelOf(editor)
  expect(model.src).toBe(`data:model/gltf-binary;base64,${b64(REPLACEMENT.glb)}`)
  expect(model.bounds).toEqual(REPLACEMENT.bounds)
  expect(model.camera).toEqual(fitCamera(REPLACEMENT.bounds as typeof BOUNDS, ASPECT))
  expect(picture(editor).imageDataUrl).toBe(`data:image/png;base64,${b64(PNG)}`)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
})

it('Replace model with no file picked changes nothing', async () => {
  const { editor, ctx, before } = setup()
  await runModel3dCommand('replace', { ...ctx, file: Promise.resolve(null) })
  expect(editor.getJSON()).toEqual(before)
})
