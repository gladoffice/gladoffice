// SPDX-License-Identifier: Apache-2.0

/**
 * three.js as one chunk (docs/spec/scene3d.md, Budgets). Left alone, Rollup cuts what the
 * 3D editor shares with the 3D viewer and the 3D element of Design, Slides and Docs into
 * one chunk per sharing pattern (three.js, the loaders, the view, the save code): four
 * requests in the editor's first open where one does. The group holds three.js with the
 * glTF, OBJ and STL loaders, the orbit controls and core's `./io` and `./view` modules the
 * editor and the viewer open with, and core's scene document (`./doc` with the animation
 * model it reads), which the editor opens with and the 3D clip of Design, Slides and Video
 * loads with three.js; never the decoders, the exporters, the gizmo or the edit overlay,
 * which load on use. No lucide icons: each package keeps its own copy of the icons it
 * imports, so a shared icon adds no request (`ownLucideIcons`, own-lucide-icons.ts).
 */
const threeOpening = new RegExp(
  [
    /\/node_modules\/three\/build\//,
    /\/node_modules\/three\/examples\/jsm\/(?:loaders\/(?:GLTF|OBJ|STL)Loader|controls\/OrbitControls|utils\/(?:BufferGeometry|Skeleton)Utils)\.js$/,
    /\/packages\/scene3d-core\/src\/io\/(?:load|gltf|obj|stl|pictures|dispose|rest|stats|save)\.ts$/,
    /\/packages\/scene3d-core\/src\/view\/(?:scene-view|pick|rig)\.ts$/,
    // usage.ts with doc.ts, which imports it: alone it was a chunk that read the animation
    // model's SCENE_CLIP from this one at load while this one imported it (build 35: an image
    // paste threw "Cannot access before initialization")
    /\/packages\/scene3d-core\/src\/doc\/(?:doc|file|material|nodes|primitives|usage)\.ts$/,
    /\/packages\/scene3d-core\/src\/anim\/(?:model|tracks|types)\.ts$/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)

/**
 * The colour dropdown and palette with the ui modules Docs and Sheets share (scene3d.md,
 * Budgets): the 3D editor's colour fields import `@gladoffice/ui`'s ColorDropdown,
 * menu, palette and stylesheet, which Sheets opens with; left to Rollup that
 * cut them into files of their own in Sheets' first open. Pinned with the modules next's
 * shared chunk holds (`office` since the font move) (it imports only Svelte's chunk), Docs and Sheets keep their file
 * count and the 3D editor loads that one chunk. A module added here enters all three
 * first opens.
 */
const uiColourGroup = new RegExp(
  [
    /\/packages\/ui\/src\/(?:pasted-html|wheel-zoom|color-palette|ai-panel-prefs|ai-panel-prefs-store|shell-language)\.ts$/,
    /\/packages\/ui\/src\/(?:color-picker|dropdown|ribbon-collapse|ai-panel-prefs)\.css$/,
    /\/packages\/ui\/src\/fonts\/office\.css$/,
    /\/packages\/ui\/src\/svelte\/menu\.ts$/,
    // the component and its style module (`?svelte&type=style&lang.css`); its palette
    // (ColorPicker) stays out, loaded on the field's first open
    /\/packages\/ui\/src\/svelte\/ColorDropdown\.svelte(?:\?|$)/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)

/**
 * The chunk every first open and the shell load with links (`plain-click`), as Rollup made
 * it on next: the tokens, the plain-click handler, the popover dismiss the colour dropdown
 * imports, and Svelte's version stamp. Pinning the colour dropdown into `fonts` made Rollup
 * cut the dismiss and the stamp into a file of their own in every first open; pinned here,
 * the chunk stays as it was, the stamp still loading before any component that needs it.
 */
const plainClickGroup = new RegExp(
  [
    /\/packages\/ui\/src\/(?:tokens\.css|plain-click\.ts|popover-dismiss\.ts)$/,
    /\/node_modules\/svelte\/src\/(?:version|internal\/disclose-version)\.js$/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
)

/**
 * `three` for three.js and the 3D opening modules, `fonts` for the ui colour group,
 * `plain-click` for the shared links chunk; undefined leaves a module to Rollup.
 */
export function scene3dChunk(path: string): string | undefined {
  if (threeOpening.test(path)) return 'three'
  if (uiColourGroup.test(path)) return 'fonts'
  return plainClickGroup.test(path) ? 'plain-click' : undefined
}
