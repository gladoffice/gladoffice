// SPDX-License-Identifier: Apache-2.0
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lucideFiles, lucideImports, scene3dChunks } from '../config/scene3d-chunks'

const repoRoot = resolve(__dirname, '../../..')

describe('the 3D chunk groups (scene3d.md, Budgets)', () => {
  it('maps Lucide export names and aliases to icon files', () => {
    const files = lucideFiles(
      "export { default as Grid, default as Grid3x3 } from './icons/grid-3x3.mjs';\n" +
        "export { default as MousePointer2 } from './icons/mouse-pointer-2.mjs';",
    )
    expect(files.get('Grid3x3')).toBe('grid-3x3')
    expect(files.get('Grid')).toBe('grid-3x3')
    expect(files.get('MousePointer2')).toBe('mouse-pointer-2')
  })

  it('reads the icons a source imports from lucide', () => {
    expect(lucideImports("import { Box, Camera as Cam,\n  Eye } from 'lucide'")).toEqual([
      'Box',
      'Camera',
      'Eye',
    ])
  })

  it('groups three.js with the opening io and view modules, and the editor icons', () => {
    const chunk = scene3dChunks(repoRoot)
    expect(chunk('/r/node_modules/three/build/three.core.js')).toBe('three')
    expect(chunk('/r/node_modules/three/examples/jsm/loaders/GLTFLoader.js')).toBe('three')
    expect(chunk('/r/packages/scene3d-core/src/view/scene-view.ts')).toBe('three')
    expect(chunk('/r/packages/scene3d-core/src/io/save.ts')).toBe('three')
    // loaded on use: decoders, exporters, the gizmo
    expect(chunk('/r/packages/scene3d-core/src/io/decoders.ts')).toBeUndefined()
    expect(chunk('/r/node_modules/three/examples/jsm/loaders/DRACOLoader.js')).toBeUndefined()
    expect(chunk('/r/node_modules/three/examples/jsm/exporters/STLExporter.js')).toBeUndefined()
    expect(chunk('/r/packages/scene3d-core/src/view/gizmo.ts')).toBeUndefined()
    expect(chunk('/r/node_modules/lucide/dist/esm/icons/magnet.mjs')).toBe('scene3d-icons')
    expect(chunk('/r/node_modules/lucide/dist/esm/icons/trash-2.mjs')).toBeUndefined()
  })
})
