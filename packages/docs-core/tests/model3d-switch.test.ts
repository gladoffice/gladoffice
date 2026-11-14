// SPDX-License-Identifier: Apache-2.0
// The 3D switch in the Docs op catalog (docs/spec/scene3d.md, Feature switch): Vitest builds
// with it off, so the op that makes a 3D picture is gone; with3d puts it back.
import { describe, expect, it } from 'vitest'
import { executeOps, opCatalog, opNames, opSignatures } from '../src/ai/ops'
import { AGENT_TOOLS } from '../src/ai/tools'
import { OPS_GUIDE } from '../src/ai/protocol'
import { editorWith, model3d } from './model3d-helpers'

describe('the 3D switch in the Docs op catalog', () => {
  it('in-app agent catalog excludes insertModel3d when off', async () => {
    expect(opNames()).not.toContain('insertModel3d')
    expect(opNames(false)).not.toContain('insertModel3d')
    expect(opSignatures(false).join('\n')).not.toContain('insertModel3d')
    expect(opCatalog(false).map((d) => d.name)).not.toContain('insertModel3d')
    expect(AGENT_TOOLS.find((t) => t.name === 'apply_ops')!.description).not.toContain(
      'insertModel3d',
    )
    expect([OPS_GUIDE].flat().join('\n')).not.toContain('insertModel3d')
    // the camera of an existing 3D picture stays
    expect(opNames(false)).toContain('setModel3dCamera')
    const { editor } = await editorWith([])
    const out = executeOps(editor, [
      { op: 'insertModel3d', afterBlockIndex: -1, src: model3d().src },
    ])
    expect(out.ok).toBe(false)
    expect(out.error).toContain('unknown op "insertModel3d"')
    editor.destroy()
  })

  it('in-app agent catalog includes insertModel3d when on', () => {
    expect(opNames(true)).toContain('insertModel3d')
    expect(opSignatures(true).join('\n')).toContain('insertModel3d')
    expect(opCatalog(true).map((d) => d.name)).toContain('insertModel3d')
  })
})
