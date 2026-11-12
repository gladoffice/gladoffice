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
})
