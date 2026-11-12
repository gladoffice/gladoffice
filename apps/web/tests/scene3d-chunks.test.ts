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

  it("keeps the colour palette in Docs' and Sheets' shared chunk, which the 3D editor loads", () => {
    for (const id of [
      '/r/packages/ui/src/color-palette.ts',
      '/r/packages/ui/src/color-picker.css',
      '/r/packages/ui/src/shell-language.ts',
      '/r/packages/ui/src/dropdown.css',
      '/r/apps/docs/src/renderer/fonts/fonts.css',
      '\0/r/node_modules/react/index.js?commonjs-module',
      '/r/node_modules/react/cjs/react-jsx-runtime.production.js',
    ])
      expect(scene3dChunk(id), id).toBe('fonts')
    for (const id of [
      '/r/packages/ui/src/svelte/ColorDropdown.svelte',
      '/r/packages/ui/src/svelte/ColorPicker.svelte',
      '/r/packages/ui/src/tokens.css',
      '/r/packages/ui/src/FileMenu.svelte',
      '/r/node_modules/react-dom/index.js',
      '/r/node_modules/react/cjs/react.development.js',
    ])
      expect(scene3dChunk(id), id).toBeUndefined()
  })
})
