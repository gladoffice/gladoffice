// SPDX-License-Identifier: Apache-2.0
// The 3D picture's ops (docs/spec/docs-model3d.md, AI and outside agents).
import { describe, expect, it } from 'vitest'
import { executeOps } from '../src/ai/ops'
import { isModel3dPosterStale, type DocModel3d } from '../src/model3d/picture'
import { editorWith, firstPicture, model3d, pictureNode } from './model3d-helpers'

describe('3D picture ops', () => {
  it('insertModel3d adds a 3D picture with a stale poster', async () => {
    const { editor } = await editorWith([])
    const src = model3d().src
    const outcome = executeOps(editor, [
      { op: 'insertModel3d', afterBlockIndex: -1, src, view: 'front' },
    ])
    expect(outcome.ok, JSON.stringify(outcome)).toBe(true)
    const { attrs } = firstPicture(editor)
    expect(attrs).toMatchObject({ blockType: 'image', imageWidthPx: 480, imageHeightPx: 360 })
    const m = attrs.model3d as DocModel3d
    expect(m.camera).toMatchObject({ azimuth: 0, elevation: 0 })
    expect(m.bounds.radius).toBeCloseTo(Math.sqrt(3))
    expect(isModel3dPosterStale(attrs)).toBe(true)
    const refused = executeOps(editor, [
      { op: 'insertModel3d', afterBlockIndex: -1, src: 'data:image/png;base64,AAAA' },
    ])
    expect(refused.ok).toBe(false)
    editor.destroy()
  })

  it('setModel3dCamera sets a view and numbers and marks the poster stale', async () => {
    const { editor } = await editorWith([pictureNode()])
    expect(isModel3dPosterStale(firstPicture(editor).attrs)).toBe(false)
    const outcome = executeOps(editor, [
      { op: 'setModel3dCamera', target: { nodeType: 'image' }, view: 'top', azimuth: 30, fov: 30 },
    ])
    expect(outcome.ok, JSON.stringify(outcome)).toBe(true)
    const { attrs } = firstPicture(editor)
    expect((attrs.model3d as DocModel3d).camera).toMatchObject({
      azimuth: 30,
      elevation: 89,
      fov: 30,
    })
    expect(isModel3dPosterStale(attrs)).toBe(true)
    expect(executeOps(editor, [{ op: 'setModel3dCamera', target: { nodeType: 'image' } }]).ok).toBe(
      false,
    )
    editor.destroy()
  })
})
