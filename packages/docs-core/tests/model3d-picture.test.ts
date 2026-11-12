// SPDX-License-Identifier: Apache-2.0
// The 3D picture in the editor (docs/spec/docs-model3d.md, The 3D picture and Editor).
import { describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { editorExtensions } from '../src/editor/extensions'
import { clampCamera, GLB_DATA_URL, Model3dPictures, type DocModel3d } from '../src/model3d/picture'
import { MODEL3D_VIEW_NAMES } from '../src/ai/model3d-op-catalog'
import { changeModel3d, isModel3dPosterStale } from '../src/model3d/poster'
import * as core from '@gladoffice/scene3d-core/embed'
import type { PosterRequest } from '@gladoffice/scene3d-core/embed'
import { editorWith, firstPicture, PNG_B, pictureNode } from './model3d-helpers'

const pngB = Uint8Array.from(atob(PNG_B), (c) => c.charCodeAt(0))

describe('3D pictures', () => {
  it('turning the model is one undo step and re-renders the poster', async () => {
    const { editor } = await editorWith([pictureNode()])
    const before = firstPicture(editor)
    const camera = (before.attrs.model3d as DocModel3d).camera
    const draw = vi.fn(async (_request: PosterRequest) => pngB)
    const turned = await changeModel3d(
      editor,
      before.pos,
      (m) => ({ ...m, camera: { ...m.camera, azimuth: m.camera.azimuth + 30 } }),
      draw,
    )
    expect(turned).toBe(true)
    expect(draw).toHaveBeenCalledOnce()
    expect(draw.mock.calls[0]![0]).toMatchObject({ width: 640, height: 480 })
    const after = firstPicture(editor)
    expect((after.attrs.model3d as DocModel3d).camera.azimuth).toBeCloseTo(camera.azimuth + 30)
    expect(after.attrs.imageDataUrl).toBe(`data:image/png;base64,${PNG_B}`)
    expect(isModel3dPosterStale(after.attrs)).toBe(false)
    editor.commands.undo()
    const undone = firstPicture(editor)
    expect((undone.attrs.model3d as DocModel3d).camera).toEqual(camera)
    expect(undone.attrs.imageDataUrl).toBe(before.attrs.imageDataUrl)
    editor.destroy()
  })

  it('a double click on a 3D picture turns it', async () => {
    const onTurn = vi.fn()
    const draw = vi.fn(async (_request: PosterRequest) => pngB)
    const { editor } = await editorWith(
      [pictureNode()],
      [Model3dPictures.configure({ draw, onTurn })],
    )
    const { pos } = firstPicture(editor)
    const img = (editor.view.nodeDOM(pos) as HTMLElement).querySelector('img')!
    img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    expect(onTurn).toHaveBeenCalledWith(pos)
    // elsewhere in the document: no turn
    onTurn.mockClear()
    editor.view.dom.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(onTurn).not.toHaveBeenCalled()
    editor.destroy()
  })

  it('a resized 3D picture has a stale poster that is drawn again without an undo step', async () => {
    const draw = vi.fn(async (_request: PosterRequest) => pngB)
    const { editor } = await editorWith([pictureNode()], [Model3dPictures.configure({ draw })])
    const { pos, attrs } = firstPicture(editor)
    editor.view.dispatch(
      closeHistory(editor.state.tr).setNodeMarkup(pos, undefined, { ...attrs, imageWidthPx: 480 }),
    )
    expect(isModel3dPosterStale(firstPicture(editor).attrs)).toBe(true)
    await vi.waitFor(() => expect(isModel3dPosterStale(firstPicture(editor).attrs)).toBe(false))
    expect(draw.mock.calls[0]![0]).toMatchObject({ width: 960, height: 480 })
    expect(firstPicture(editor).attrs.imageDataUrl).toBe(`data:image/png;base64,${PNG_B}`)
    // one undo: the size back (the poster made no step of its own)
    editor.commands.undo()
    expect(firstPicture(editor).attrs.imageWidthPx).toBe(320)
    editor.destroy()
  })

  it('a copied 3D picture pastes with its model', async () => {
    const { editor } = await editorWith([pictureNode()])
    const model = firstPicture(editor).attrs.model3d as DocModel3d
    const other = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
    })
    other.commands.setContent(editor.getHTML())
    expect((firstPicture(other).attrs.model3d as DocModel3d).src).toBe(model.src)
    expect((firstPicture(other).attrs.model3d as DocModel3d).camera).toEqual(model.camera)
    editor.destroy()
    other.destroy()
  })

  it('the at-rest copies of the camera clamp, the GLB pattern and the view names agree with core', () => {
    expect(GLB_DATA_URL.source).toBe(core.GLB_DATA_URL.source)
    expect(MODEL3D_VIEW_NAMES).toEqual(Object.keys(core.MODEL3D_VIEWS))
    for (const camera of [
      { azimuth: 200, elevation: 95, distance: 0, fov: 2, target: [1, 2, 3] },
      { azimuth: -180, elevation: -95, distance: 1e9, fov: 200, target: [0, 0, 0] },
      { azimuth: 30, elevation: 10, distance: 5, fov: 45, target: [0, 1, 0] },
    ] as core.Model3dCamera[])
      expect(clampCamera(camera)).toEqual(core.clampCamera(camera))
  })
})
