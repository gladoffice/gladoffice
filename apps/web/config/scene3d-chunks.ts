// SPDX-License-Identifier: Apache-2.0

/**
 * three.js as one chunk (docs/spec/scene3d.md, Budgets). Left alone, Rollup cuts what the
 * 3D editor shares with the 3D viewer and the 3D element of Design, Slides and Docs into
 * one chunk per sharing pattern (three.js, the loaders, the view, the save code): four
 * requests in the editor's first open where one does. The group holds three.js with the
 * glTF, OBJ and STL loaders, the orbit controls and core's `./io` and `./view` modules the
 * editor and the viewer open with; never the decoders, the exporters, the gizmo or the edit
 * overlay, which load on use. The editors' icons are vendored per package instead
 * (`apps/scene3d/src/vendor/lucide/`).
 */
const threeOpening = new RegExp(
  [
    /\/node_modules\/three\/build\//,
    /\/node_modules\/three\/examples\/jsm\/(?:loaders\/(?:GLTF|OBJ|STL)Loader|controls\/OrbitControls|utils\/(?:BufferGeometry|Skeleton)Utils)\.js$/,
    /\/packages\/scene3d-core\/src\/io\/(?:load|gltf|pictures|dispose|stats|save)\.ts$/,
    /\/packages\/scene3d-core\/src\/view\/(?:scene-view|pick|rig)\.ts$/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)

/**
 * The colour palette's group, pinned as one chunk (docs/spec/scene3d.md, Budgets). Docs and
 * Sheets open with these modules in one chunk; the 3D editor's colour fields
 * (`apps/scene3d/src/ColorField.svelte`) need only the palette and its stylesheet, and left
 * alone Rollup cuts those two into a chunk of their own: two more requests in Docs' and
 * Sheets' first open. Pinned, the 3D editor loads the group instead. The list is the group
 * as Rollup made it before the 3D editor; a module added here enters every first open that
 * loads the group.
 */
const paletteGroup = new RegExp(
  [
    /\/packages\/ui\/src\/(?:pasted-html|wheel-zoom|color-palette|shape-clip|shape-library|ai-panel-prefs|ai-panel-prefs-store|ribbon-collapse|shell-language)\.ts$/,
    /\/packages\/ui\/src\/(?:color-picker|dropdown|ribbon-collapse|ai-panel-prefs)\.css$/,
    /\/apps\/docs\/src\/renderer\/fonts\/fonts\.css$/,
    /\/node_modules\/react\/(?:index|jsx-runtime|cjs\/react(?:-jsx-runtime)?\.production)\.js(?:\?|$)/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)

/**
 * `three` for three.js and the 3D opening modules, `fonts` for the colour palette's group;
 * undefined leaves a module to Rollup.
 */
export function scene3dChunk(path: string): string | undefined {
  if (threeOpening.test(path)) return 'three'
  return paletteGroup.test(path) ? 'fonts' : undefined
}
