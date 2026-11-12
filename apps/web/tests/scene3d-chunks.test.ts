// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { scene3dChunk } from '../config/scene3d-chunks'

describe('the three.js chunk (scene3d.md, Budgets)', () => {
  it('groups three.js with the opening io and view modules, never the parts loaded on use', () => {
    expect(scene3dChunk('/r/node_modules/three/build/three.core.js')).toBe('three')
    expect(scene3dChunk('/r/node_modules/three/examples/jsm/loaders/GLTFLoader.js')).toBe('three')
    expect(scene3dChunk('/r/packages/scene3d-core/src/view/scene-view.ts')).toBe('three')
    expect(scene3dChunk('/r/packages/scene3d-core/src/io/save.ts')).toBe('three')
    expect(scene3dChunk('/r/packages/scene3d-core/src/io/decoders.ts')).toBeUndefined()
    expect(
      scene3dChunk('/r/node_modules/three/examples/jsm/loaders/DRACOLoader.js'),
    ).toBeUndefined()
    expect(
      scene3dChunk('/r/node_modules/three/examples/jsm/exporters/STLExporter.js'),
    ).toBeUndefined()
    expect(scene3dChunk('/r/packages/scene3d-core/src/view/gizmo.ts')).toBeUndefined()
    expect(scene3dChunk('/r/node_modules/lucide/dist/esm/icons/magnet.mjs')).toBeUndefined()
  })

  it("puts core's scene document with three.js, which the 3D editor and the 3D clip load", () => {
    for (const id of [
      '/r/packages/scene3d-core/src/doc/doc.ts',
      '/r/packages/scene3d-core/src/doc/nodes.ts',
      '/r/packages/scene3d-core/src/anim/model.ts',
    ])
      expect(scene3dChunk(id), id).toBe('three')
    for (const id of [
      '/r/packages/scene3d-core/src/doc/mesh-node.ts',
      // the facade, which also re-exports the editor's mesh parts
      '/r/packages/scene3d-core/src/doc/index.ts',
      '/r/packages/scene3d-core/src/anim/index.ts',
      '/r/packages/scene3d-core/src/anim/player.ts',
      '/r/packages/scene3d-core/src/embed/clip.ts',
      '/r/packages/ui/src/color-palette.ts',
    ])
      expect(scene3dChunk(id), id).toBeUndefined()
  })
})
