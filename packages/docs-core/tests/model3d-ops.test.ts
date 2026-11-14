// SPDX-License-Identifier: Apache-2.0
// The 3D picture's ops (docs/spec/docs-model3d.md, AI and outside agents).
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { loadModel3dOps, needsModel3dOps } from '../src/ai/model3d-op-catalog'
import { executeOps } from '../src/ai/ops'
import { executeTool } from '../src/ai/tools'
import type { DocModel3d } from '../src/model3d/picture'
import { isModel3dPosterStale } from '../src/model3d/poster'
import { editorWith, firstPicture, model3d, pictureNode } from './model3d-helpers'

// these ops with the 3D switch on (docs/spec/scene3d.md, Feature switch); off: model3d-switch.test.ts
vi.mock('@gladoffice/platform/features', () => ({ FEATURE_3D: true, FEATURE_SVG: true, FEATURE_VIDEO: true }))

// first, while the 3D ops have not loaded (docs-model3d.md, Laziness and budgets)
describe('3D picture ops load core on use', () => {
  it('an apply_ops call with a 3D op loads the 3D ops before it runs', async () => {
    const { editor } = await editorWith([])
    const ops = [{ op: 'insertModel3d', afterBlockIndex: -1, src: model3d().src }]
    expect(needsModel3dOps(ops)).toBe(true)
    expect(needsModel3dOps([{ op: 'insertText', afterBlockIndex: -1 }])).toBe(false)
    // executeOps alone refuses: the op catalog is at rest and has not loaded the 3D ops
    expect(executeOps(editor, ops).ok).toBe(false)
    const outcome = await executeTool(
      editor,
      { id: 't1', name: 'apply_ops', input: { ops } },
      { bullet: null, ordered: null },
    )
    expect(outcome.isError, outcome.output).toBeFalsy()
    expect(needsModel3dOps(ops)).toBe(false)
    expect((firstPicture(editor).attrs.model3d as DocModel3d).bounds.radius).toBeCloseTo(
      Math.sqrt(3),
    )
    editor.destroy()
  })
})

describe('3D picture ops', () => {
  beforeAll(loadModel3dOps)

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
