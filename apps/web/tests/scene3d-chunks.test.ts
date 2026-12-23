// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { scene3dChunk } from '../config/scene3d-chunks'

describe('the three.js chunk (scene3d.md, Budgets)', () => {
  it('groups three.js with the opening io and view modules, never the parts loaded on use', () => {
    expect(scene3dChunk('/r/node_modules/three/build/three.core.js')).toBe('three')
    expect(scene3dChunk('/r/node_modules/three/examples/jsm/loaders/GLTFLoader.js')).toBe('three')
    expect(scene3dChunk('/r/packages/scene3d-core/src/view/scene-view.ts')).toBe('three')
    expect(scene3dChunk('/r/packages/scene3d-core/src/io/save.ts')).toBe('three')
    // load.ts and the document import it and it imports three.js: alone it closed a cycle
    expect(scene3dChunk('/r/packages/scene3d-core/src/io/rest.ts')).toBe('three')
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
      // its own chunk and this one imported each other (build 35)
      '/r/packages/scene3d-core/src/doc/usage.ts',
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
    ])
      expect(scene3dChunk(id), id).toBeUndefined()
  })

  it("the colour dropdown is one chunk with Docs' and Sheets' shared ui modules", () => {
    for (const id of [
      '/r/packages/ui/src/svelte/ColorDropdown.svelte',
      '/r/packages/ui/src/svelte/ColorDropdown.svelte?svelte&type=style&lang.css',
      '/r/packages/ui/src/svelte/menu.ts',
      '/r/packages/ui/src/color-palette.ts',
      '/r/packages/ui/src/color-picker.css',
      '/r/packages/ui/src/pasted-html.ts',
      '/r/packages/ui/src/shell-language.ts',
      '/r/packages/ui/src/fonts/office.css',
    ])
      expect(scene3dChunk(id), id).toBe('fonts')
    // never React, the shapes, the Sheets-only dropdowns or the lazy palette
    for (const id of [
      '/r/packages/ui/src/svelte/ColorPicker.svelte',
      '\0/r/node_modules/react/index.js?commonjs-module',
      '/r/packages/ui/src/shape-library.ts',
      '/r/packages/ui/src/shape-clip.ts',
      '/r/packages/ui/src/svelte/Dropdown.svelte',
      '/r/packages/ui/src/svelte/MenuSelect.svelte',
      '/r/packages/ui/src/svelte/HsvPicker.svelte',
    ])
      expect(scene3dChunk(id), id).toBeUndefined()
  })

  it("the links chunk keeps the popover dismiss and Svelte's version stamp with it", () => {
    for (const id of [
      '/r/packages/ui/src/tokens.css',
      '/r/packages/ui/src/plain-click.ts',
      '/r/packages/ui/src/popover-dismiss.ts',
      '/r/node_modules/svelte/src/version.js',
      '/r/node_modules/svelte/src/internal/disclose-version.js',
    ])
      expect(scene3dChunk(id), id).toBe('plain-click')
    for (const id of [
      '/r/node_modules/svelte/src/internal/flags/index.js',
      '/r/packages/ui/src/svelte/Dropdown.svelte',
    ])
      expect(scene3dChunk(id), id).toBeUndefined()
  })
})
