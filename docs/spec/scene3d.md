<!-- SPDX-License-Identifier: Apache-2.0 -->

# 3D editor (Beta)

Owner decisions, 2026-11-11 (`TODO.md`, Beta, 3D editor). The 3D editor is a scene and
animation editor. It is not a modelling program like Blender: the user places models,
gives them materials, lights and cameras, and renders images. It lives on the `beta`
branch and never reaches `next` or `main` before the owner says so.

- **Phase 1:** the scene editor (models, materials, lights, cameras), primitives,
  parametric objects with CSG that the AI can write, glTF/GLB as the native format, a CC0
  model library, rendering pictures.
- **Phase 2:** basic polygon modelling (extrude, bevel, loop cut, merge, boolean, vertex,
  edge and face editing), keyframe, skinned and morph-target animation, video export, 3D
  models in PowerPoint files (`.glb` in a pptx), 3D scenes in Slides, Docs, websites and
  Video.

Owner rules for every part: keep it simple and light; load on use; nothing new in the
shell's initial JavaScript or in another editor's first open; no GPL, LGPL, AGPL or MPL
dependency; no CC-BY asset; theme tokens only; a pointer cursor on every control; no
third-party request at runtime.

## Feature switch: hidden in Alpha

Owner decision, 2026-11-13: Alpha ships without the 3D editor. Everything in this spec
sits behind `FEATURE_3D` (`docs/spec/architecture.md`, Feature switches), off unless the
build sets `GLADOFFICE_FEATURE_3D=on`. With it off:

- Home has no 3D card and no 3D template or sample counts; File › New has no 3D; the
  `#/new/3d` route and the 3D sample scene list fall back like an unknown route; the
  samples gallery has no 3D category.
- No file opens in the 3D editor: `.glb`, `.gltf`, `.obj` and `.stl` open in the 3D model
  viewer, which stays (it is on `next`), and neither the viewer nor any other tab offers
  Open with › 3D or Edit in 3D editor. The installed app's and the desktop app's file
  handlers for these formats stay, since they open the viewer.
- Insert › 3D model is gone from Design and Docs; Video offers no 3D clip; the model
  library offers no insert into a 3D scene. Slides and Website & App keep the 3D model element
  and the 3D model fly-through (owner approval, 2026-11-25; fly-through.md, 3.2;
  scene3d-embed.md, Without the 3D switch).
- The in-app agent has no 3D tools or ops but `addModel3d` (fly-through.md, 3.2), and the MCP tool list has no `model3d_*` tools
  but `model3d_library_search` (76,284 bytes off, 80,765 on: about 4.4 KB of the tool-list budget freed).
- The CLI's `model3d` command has only `search`, and `gladoffice guide` neither lists nor prints the
  `3d` guide (its usage, the domain list and `--fingerprint`), as the MCP guide hides it;
  the SVG switch does the same for `svg` (audit, 2026-11-18). The library search stays
  because `addModel3d` takes its ids as `model:<id>` in every build (video.md, 12, Outside
  agents; 2026-12-11); its answer then names only that op. Acceptance
  (`packages/cli/tests/guide-features.test.ts`): `the CLI guide hides 3d while the 3D switch
is off`, `model3d search lists library ids while the 3D switch is off`;
  (`packages/cli/tests/mcp.test.ts`) `tool list keeps only the model library search of
model3d_* and no 3D guide domain when off`.
- Documents that already contain 3D elements or 3D clips open, render and export as
  before: posters, the live view in exported sites and 3D clips in exported videos. The
  element can be moved, resized, turned and deleted as before; only the controls that
  make or edit 3D content are hidden (Edit in 3D editor everywhere; in Design also
  replacing the model from a file or the library).
- No `import()` of `apps/scene3d`, the model library or the 3D agent is reachable from
  the first open; the scene3d-core modules that render existing content load as before.

## Packages

| Path                     | Package                     | What                                                                                                      |
| ------------------------ | --------------------------- | --------------------------------------------------------------------------------------------------------- |
| `packages/scene3d-core`  | `@gladoffice/scene3d-core`  | No UI: reading and writing models, the scene document and its operations, recipes, the view, rendering    |
| `apps/scene3d`           | `@gladoffice/scene3d`       | The editor (Svelte 5): viewport, outliner, properties, toolbar, library browser                           |
| `packages/model-library` | `@gladoffice/model-library` | The CC0 model library: catalogue, sources, search                                                         |
| `packages/viewer-model`  | `@gladoffice/viewer-model`  | The 3D model viewer ([viewers.md](viewers.md), 3D model); it takes reading, saving and the view from core |

`scene3d-core` is built on **three.js** (MIT, version pinned to the viewer's), imported by
path so the rest is tree-shaken. Its parts are subpath exports, so each user loads only
what it needs:

| Subpath    | Folder        | Holds                                                                                                                        | DOM or WebGL           |
| ---------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `./io`     | `src/io/`     | glTF, GLB, OBJ and STL readers; GLB, OBJ and STL writers; model statistics; decoders (on use)                                | no                     |
| `./view`   | `src/view/`   | the WebGL view the viewer and the editor share: renderer, orbit, grid, axes, light rig, theme                                | yes                    |
| `./doc`    | `src/doc/`    | the scene document, node kinds, operations, undo, saving and opening with GladOffice extras                                  | no                     |
| `./recipe` | `src/recipe/` | parametric objects: the recipe format, expressions, building geometry, CSG (on use), the gallery                             | no                     |
| `./render` | `src/render/` | rendering a picture of a scene from a camera                                                                                 | yes                    |
| `./agent`  | `src/agent/`  | the operation catalog, guide, read, apply and check for models; the editor's agent surface                                   | no                     |
| `./anim`   | `src/anim/`   | playing a document's animation (`Player`); the keys and clips the document keeps                                             | no                     |
| `./embed`  | `src/embed/`  | a 3D model on a page: orbit camera, GLB bounds, poster drawing, live view, file reading ([docs-model3d.md](docs-model3d.md)) | `draw`, `live`, `file` |
| `./am3d`   | `src/am3d/`   | Office's `am3d:model3d` (PowerPoint and Word) read and written, its camera mapping ([pptx-3d.md](pptx-3d.md))                | no                     |

`./io`, `./doc`, `./recipe`, `./agent` and `./anim` run in Node (unit tests, the CLI). The viewer imports only
`./io` and `./view`; nothing of `./doc`, `./recipe` or `./render` is in its first open.

## Kind, files and the shell

- **Kind id:** `scene3d`. Name in the interface: **3D** (Home card, tab tile, New menu).
  The viewer keeps the kind `model`.
- **Native format: GLB.** A new scene is `Untitled.glb`. The editor opens `glb`, `gltf`
  (self-contained), `obj` and `stl`; a file that is not GLB opens as a new scene holding
  that model and saves as GLB beside the original (as Audio does for formats it does not
  write); the extension decides, so a `.gltf` is never overwritten with GLB bytes. Acceptance:
  `a .gltf opens as a new scene that saves as GLB beside it` (`apps/scene3d/tests/editor.test.ts`).
- **Open with:** `glb`, `gltf`, `obj` and `stl` keep the 3D model viewer as their first
  editor and list the 3D editor second (`editors: ['model', 'scene3d']`,
  `apps/web/src/file-kind.ts`). The viewer's File row gets **Edit in 3D editor**, which
  opens the same file in a 3D editor tab.
- **Kind colour** (owner decision, 2026-11-12, Beta palette): a saturated orange, the strong sibling
  of the 3D viewer's soft orange tile `#F6BF8C`.

  | Kind | Base (tile) | Accent, light | Hover, light | Accent, dark | Hover, dark |
  | ---- | ----------- | ------------- | ------------ | ------------ | ----------- |
  | 3D   | `#F57C00`   | `#B34A00`     | `#8F3B00`    | `#FFA94D`    | `#FFC078`   |

  Tokens `--kind-scene3d*` in `packages/ui/src/tokens.css`, the row in
  [shell.md](shell.md), Kind colours, and the checks of
  `apps/web/tests/kind-colours.test.ts`. If a value fails a contrast rule of shell.md, the
  implementer takes the nearest shade of the same hue that passes and records it there.

- **Shell wiring:** `EditorKind` gets `scene3d`; a page editor
  (`apps/web/src/page-editors.ts`), mounted in the shell page like Audio; a Home card
  after Audio (`laterCards`); New links; a tile icon (lucide `box`); the build's
  first-open budget (Budgets below).
- **Save As and Export:** Save writes GLB. Export: GLB, OBJ, STL (the writers of `./io`,
  each loaded on use) and Image (Render below). Save As offers GLB, OBJ and STL; OBJ and
  STL are exports (`export: true`, [shell.md](shell.md), Save as type): the shell writes a
  copy and the tab keeps its scene, name, format and undo history (usability review,
  2026-11-13: a Save As to OBJ used to replace the scene with the flattened file). The
  Save As note for them says that only the shapes are kept ([shell.md](shell.md), Save as
  type, `model/*`).

## The view (`./view`)

The viewer's `ModelScene` moves to core as `SceneView` and keeps its behaviour
([viewers.md](viewers.md), 3D model): rendering on demand, orbit, pan and zoom with
mouse, touch and keys, Reset view, wireframe, the neutral light rig, grid and axes, theme
tokens for background and grid. The editor adds through options, not a second class:

- `SceneView` shows any `Object3D` root and never owns it (the document does).
- `setCamera(camera | null)`: look through a scene camera, or the free orbit camera.
- `pick(x, y)`: the id of the nearest selectable node under a canvas point, or `null`.
- `groundCenter()`: the view's centre on the ground, where the camera's centre ray meets
  y = 0 (the point under the orbit target when the camera looks level or up); a library
  model is added there (pure part: `groundCenterOf(camera, fallback)`).
- `select(ids)`: outlines the selected nodes (a `BoxHelper` per node in the accent
  colour; no post-processing pass).
- `gizmo(mode)`: `'move' | 'rotate' | 'scale' | null` with three.js `TransformControls`
  on the selection (loaded with the editor, not with the viewer); a drag reports
  `onTransform(id, { position, rotation, scale }, done)`.
- `lights: 'rig' | 'scene'`: the neutral rig, or only the scene's own lights; the editor
  uses the rig until the scene has a light, the Render image always uses `'scene'`
  with the rig as the fallback for a scene without lights.
- Helpers for lights and cameras (three.js helpers) are drawn in the editor only and are
  never exported or rendered.

The API: `new SceneView(root, { lights?, helpers?, ground?, accent?, keys?, onTransform? })`
(`ground`: a fixed 20 m grid at y = 0 and Reset view framing the whole scene, for the
editor; `accent`: the colour token of the selection outline, read with the theme, by
default `--accent`, the editor's `--kind-scene3d-accent`; `keys: false` leaves the arrow
keys to the editor, which nudges with them; the viewer passes no options), `attach(host)`, `resetView()`, `setView('front' | 'right' |
'top')`, `frame(ids?)` (the selection, or the whole scene; a light or a camera, which
has no box, is framed at its place, so Add and Frame selection bring it into view; with
`ground` the framed sphere fits the canvas's shorter side with room around it, about 3.4
radii away on a wide canvas, so a new object never touches the edge: `frameBox` and
`frameDistance`, `src/view/pick.ts`; the viewer keeps its closer view), `setBackground(colour |
null)` (the scene's background colour, or null for the theme's canvas colour),
`currentCamera()` (the camera the view draws from now), `setWireframe`,
`setShading('solid' | 'wireframe' | 'rendered')` (Rendered: PCF soft shadows from the
key light and the scene's own shadow-casting lights, every mesh casting and receiving, a
shadow catcher on the ground; the rig and shadow settings are `src/view/rig.ts`, which the
render shares), `setGrid`,
`setAxes`, `setLights(mode)`, `setCamera`, `pick(x, y)` (CSS pixels from the canvas's
corner), `select(ids)`, `gizmo(mode): Promise<void>` (loads `./view/gizmo.ts` on first
use), `snap(metres | null, degrees | null)` (kept, and applied when the gizmo loads), `refresh()` (the editor calls it on every
document change: outlines, helpers and the gizmo follow), `render()`, `focus()`,
`dispose()`. While a gizmo drag runs the node follows it and `onTransform(…, false)`
reports each change; at its end the node is put back where the drag started and
`onTransform(…, true)` reports the end, so that the editor's `transform` operation
records the start for undo. The parts without a renderer (`pickAt`, `pickId`, `nodeIdOf`,
`findNode`, `selectionChange`, `frameBox`, `frameDistance`) are exported and tested in Node
(`a light or a camera is framed at its place`, `a framed object keeps room to the canvas
edge`).

## The document (`./doc`)

The document is a three.js scene graph with our data in `userData.gd`. There is no second
model beside it: what the view draws is the document.

```ts
type NodeKind = 'group' | 'model' | 'primitive' | 'recipe' | 'light' | 'camera'

interface NodeData {
  // object.userData.gd; written to glTF extras as `gladoffice`
  id: string // short, unique in the document, stable across save and open
  kind: NodeKind
  shape?: PrimitiveShape // primitive
  params?: Record<string, number> // primitive sizes, or the recipe's parameter values
  recipe?: Recipe // recipe (./recipe)
  hidden?: boolean // in the file only: glTF has no visibility
  castShadow?: boolean // in the file only: a light casts shadows
}

interface SceneDocOptions {
  buildRecipe?: RecipeBuilder // default: buildRecipe of ./recipe, imported on first use; tests inject one
}

class SceneDoc {
  readonly root: Scene
  static create(options?: SceneDocOptions): SceneDoc // an empty scene with default settings
  static open(bytes: Uint8Array, name: string, options?: SceneDocOptions): Promise<SceneDoc> // glb, gltf, obj, stl
  save(): Promise<Uint8Array> // GLB with extras
  node(id: string): Object3D | undefined
  describe(): SceneNode[] // a plain JSON tree (id, kind, name, transform, params, material) for the outliner, the AI and the CLI
  readonly scene: SceneSettings // { background: '#rrggbb' | null, ambient, ambientColor, activeCamera: id | null }
  readonly ambientLight: AmbientLight // the scene's ambient light: a child of root, not a node
  addAsset(bytes: Uint8Array, name: string): Promise<string> // a model (glb, gltf, obj, stl) or a picture (png, jpeg, webp, gif; browser only)
  apply(ops: SceneOp[], label?: string, options?: { autoKey?: number }): Promise<void> // one undo step; rejects the whole batch on a bad op
  describeAnimation(): AnimationInfo // clips, tracks and keys (Phase 2: animation)
  keyable(id: string): AnimProperty[] // the properties of a node that take keys
  undo(): boolean
  redo(): boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly dirty: boolean
  markSaved(): void
  onChange(listener: (change: { ids: string[]; structure: boolean }) => void): () => void
  dispose(): void
}
```

`./doc` also exports `SceneOpError` (`index`, `op`, `reason`, `usage`), `OP_USAGE` (each
operation's usage line, which `SceneOpError` names and `./agent`'s catalog shows), `LIMITS` and
`primitiveDefaults` (each shape's parameters and defaults, for the editor's size fields),
and the types `SceneOp`, `SceneNode`, `NodeSpec`, `NodeData`, `NodeKind`,
`PrimitiveShape`, `MaterialSpec`, `LightProps`, `CameraProps`, `SceneSettings`,
`SceneChange`, `Recipe`, `RecipeBuilder`, `ApplyOptions` and the animation types
(`AnimationInfo`, `ClipInfo`, `AnimTrack`, `AnimKey`, `AnimProperty`, `KeyValue`, `Ease`,
`AnimOp`). `SceneNode` is `{ id, kind, name, visible,
position, rotation, scale, children }` plus, by kind, `shape` and `params` (with the
defaults filled in) and `material` (primitive), `recipe` (the recipe's name), `params`,
`slots` (the recipe's material names) and `materials` (its material overrides, when it
has any) (recipe), `slots` (a model's material names) and `material` (a model with one material,
such as a Boolean's result, so the panel shows its Material section), `light` (`{ light, color, intensity, range,
angle, penumbra, castShadow }`) or `camera` (`{ camera, fov, size, near, far }`); only a
group has `children` that are not empty. New ids are `n1`, `n2`, …; asset ids `a1`, `a2`, …. A recipe node
is a group whose one child is the built object; a model node is the model's own object
with its parts under it. Lights and cameras face -Z; one added without `rotation` faces
the origin, and without `position` it gets a default place.

Units are metres, Y is up, right-handed (glTF). Angles in operations and in `describe()`
are degrees, Euler XYZ. Colours are `#rrggbb`.

### Operations

Operations are plain JSON and are the only way to change a document: the editor's own
edits, undo and redo, the AI and the CLI all use them. `apply` runs a batch as one undo
step; a bad operation rejects the whole batch with an error that names its index, the
reason and the usage, and leaves the document unchanged. Each operation records what it
needs to undo itself (inverse operations, or the detached object for a removal). The described
tree rounds light, camera and transform values; an operation changes only the values that differ
from what is described, so the others keep the full precision they were read with (also when a value is typed exactly as shown), as does a
value brought back by undo.

| Operation   | Fields                                                      | Does                                                                         |
| ----------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `add`       | `node` (below), `parent?`, `index?`, `id?`                  | adds a node; without `id` the document mints one                             |
| `remove`    | `id`                                                        | removes a node and its children                                              |
| `duplicate` | `id`, `newId?`                                              | a copy beside the original (own geometry and material)                       |
| `move`      | `id`, `parent?`, `index?`                                   | new parent or order; the world transform stays                               |
| `transform` | `id`, `position?`, `rotation?`, `scale?`                    | sets the local transform (each a `[x, y, z]`)                                |
| `rename`    | `id`, `name`                                                | the name shown in the outliner and written to the file                       |
| `visible`   | `id`, `visible`                                             | shows or hides                                                               |
| `set`       | `id`, `params`                                              | primitive sizes, recipe parameter values, light or camera properties         |
| `material`  | `id`, `material` (below), `slot?`                           | changes the material of a primitive; on a model, of the slot named or of all |
| `scene`     | `background?`, `ambient?`, `ambientColor?`, `activeCamera?` | scene settings                                                               |

The animation operations (`key`, `unkey`, `retime`, `clip`, `clipRemove`, `duration`) are
in Phase 2: animation.
The modelling operations (`mesh`, `boolean`) are in Phase 2: modelling.

`add`'s `node` is one of:

- `{ kind: 'group', name? }`
- `{ kind: 'primitive', shape, params?, material?, name? }`; shapes and their parameters
  (defaults give an object about 1 m across, resting on the ground plane):
  `box` (`width`, `height`, `depth`), `sphere` (`radius`), `cylinder` (`radius`,
  `height`), `cone` (`radius`, `height`), `torus` (`radius`, `tube`), `plane` (`width`,
  `depth`), `capsule` (`radius`, `height`), and `segments` on the round ones (8 to 128).
- `{ kind: 'recipe', recipe, params?, name? }` (Parametric objects below)
- `{ kind: 'model', asset, name? }`: a model read from a file. `asset` is an id from
  `doc.addAsset(bytes, name)`, which reads the file with `./io` and keeps the parsed
  object until the operation uses it; a model's meshes and materials come in as they
  are, and the whole model is one node in the outliner with its parts under it.
- `{ kind: 'light', light: 'directional' | 'point' | 'spot', color?, intensity?, range?, angle?, penumbra?, name? }`
- `{ kind: 'camera', camera: 'perspective' | 'orthographic', fov?, size?, near?, far?, name? }`

and every `node` takes `position?`, `rotation?` and `scale?`. A parent (`add`, `move`) is
the scene (`parent` left out or `null`) or a group; `index` counts the parent's nodes.

`set`'s `params` are numbers for a primitive's sizes and a recipe's values (within the
recipe's `min` and `max`, whole for an `integer` parameter); for a light `color`
(`#rrggbb`), `intensity`, `range`, `angle` (degrees, the spot's half angle), `penumbra`
(0 to 1) and `castShadow` (true or false); for a camera `camera` (`'perspective'` or
`'orthographic'`: the node keeps its id), `fov`, `size` (the view's height in metres),
`near` and `far`.

`material`: `{ color?, metalness?, roughness?, emissive?, emissiveIntensity?, opacity?,
doubleSided?, map? }`. It is a `MeshStandardMaterial` (glTF's metallic-roughness model).
`map` is an asset id of an image (`doc.addAsset`), or `null` to remove it. Phase 1 has
the base colour texture only.

Limits: 10,000 nodes; 5,000,000 triangles in a document (the operation that would pass
it is rejected); 100 undo steps (undoing all of them after more edits leaves the scene
changed, so dirty). A model file is judged before three.js reads it
(`loadModel`, security review 2026-11-13): a glTF with more than 10,000 nodes (200,000
nodes drawing one mesh hung), and an OBJ or ASCII STL with more than 1,000,000 triangles
(three's text readers hold them as plain numbers first: 3 million took over 2 GB), are
unreadable (acceptance `a model past the node or triangle limit is refused before
three.js reads it`).

### Saving and opening

- `save()` writes a GLB with three.js `GLTFExporter`. Lights use `KHR_lights_punctual`;
  cameras are glTF cameras. Each of our nodes carries `extras.gladoffice` (`NodeData`),
  and the scene carries `extras.gladoffice` with `{ format: "glad-scene3d", schema: 1,
background, ambient, ambientColor, activeCamera }`. The optional `minor` is written
  above 0. A primitive or a recipe is written as its mesh, so
  Blender and every other program read the file as plain geometry. The writer takes the
  extras and leaves out the ambient light without touching the scene, so a frame drawn or
  a click while a save runs sees the scene as it is.
- `open()` reads through `./io`. In a scene with supported extras, a node with
  `extras.gladoffice` becomes that kind again,
  and its geometry is built from `shape`, `params` and `recipe`, not taken from the file,
  so it stays adjustable. Every other mesh subtree directly under the scene becomes a
  `model` node, a glTF light or camera a `light` or `camera` node. Ids missing in the
  file are minted.
- Scene extras with `version: 1` and no `format` read as schema 1. A higher major opens
  the GLB or glTF as plain geometry with its standard glTF lights, cameras and animations,
  **read-only** (owner decision, 2026-11-30): `open` calls `onNewer` with the newer-file
  error's data (`format: "glad-scene3d"`, `fileSchema`, `appSchema`), and the editor tells
  the shell (`onSaveAsFirst`, `onNewerFormat`), which shows the newer-file notice and makes
  the first Save a Save As (shell.md, A file of a newer version). The scene is never saved
  over with its newer extras stripped. The command line refuses such a scene
  (`newer_format`); a 3D element's clip in a design draws its plain geometry.
  A higher minor of schema 1 skips unknown fields, shows the shell's newer-version
  notice and makes the first Save a Save As.
- Outside files are never fetched ([viewers.md](viewers.md), 3D model).
- **What a file holds beside its scene** (`src/io/rest.ts`, 2026-12-23). A save writes back
  what it can carry safely and never leaves out the rest unasked:
  - Written back: the file's `asset.copyright` and `asset.extras` (often its author, license
    and source); the shown scene's name; its other scenes, after the shown one, which
    becomes scene 0 (their nodes, meshes and materials; a node two scenes share becomes one
    in each); the address of a picture outside the file, which is blank here
    (`LoadOptions.keepOutside`, for the file a document is opened from only: a model added to
    a scene, a page or a design never brings an address with it); and an unknown extension of
    a node, a material or a scene whose data refers to no other part of the file.
  - glTF parts refer to each other by index or by JSON pointer, and a save numbers them anew.
    So data with a whole number of 0 or more, or a string that starts with `/`, counts as a
    reference (one question too many beats a wrong reference), and so does an extension the
    file lists in `extensionsRequired`, or one anywhere else (the file, a mesh, a texture…).
  - Not written back: those extensions, `KHR_materials_diffuse_roughness` (three.js reads it
    and does not write it), `KHR_materials_pbrSpecularGlossiness` (a second version of the
    material, which would override an edit in programs that know it) and the animations of
    the other scenes. `SceneDoc.rest.notKept` names them. The editor then calls
    `onSaveAsFirst`, so that the first Save asks where ([shell.md](shell.md), Save state),
    and its message bar names them. A linked tab (a design's model) only names them: asking
    where would drop its link, and Save writes into the design. `model3d apply`
    refuses to write over the file (`unsupported`; `--out` another path), as `svg apply` does
    for a newer drawing, and otherwise lists them in `detail.not_kept`.
  - three.js writes a light's target as an empty node; opening drops it (an empty node without
    a name), in every scene, and keeps a light's other children.
  - The viewer's Save As writes the shown scene only, with the copyright and `asset.extras`.

  Acceptance (`packages/scene3d-core/tests/doc-rest.test.ts`): `a saved scene keeps the
copyright of its file`, `the other scenes of a file are written back after the shown one`,
  `the scene keeps its animation beside another scene, whose own animations are named`,
  `a picture outside the file is written back as its address`, `a model added to a scene
brings no address of an outside picture`, `an unknown extension that refers to nothing is
written back where it was`, `an unknown extension that may refer to another part, or that the
file needs, is named and left out`, `a saved scene keeps the author, licence and source in
its asset extras`, `the shown scene keeps its name`, `a light keeps its children on every open
and save, in the shown scene and another`, `the old specular-glossiness material is named and
left out, as it would override an edit`; `a file with parts a save leaves out asks the shell for
Save As and names them` (`apps/scene3d/tests/save.test.ts`); `model3d apply in place keeps the
copyright, the other scenes and outside pictures`, `model3d apply never writes over a file
with parts a save leaves out` (`packages/cli/tests/model3d-textures.test.ts`).

- **Textures** (`src/io/pictures.ts`, two plugins on three.js's own `GLTFLoader` and
  `GLTFExporter`, no other dependency). A picture inside the file (a buffer view or a
  `data:` URI) is kept as its encoded bytes and MIME type, and a GLB written from the
  scene writes those bytes back unchanged (with `EXT_texture_webp` for WebP and
  `KHR_texture_basisu` for KTX2), so a JPEG is not re-encoded as a larger PNG and nothing
  is lost. Where nothing decodes pictures (no `createImageBitmap`: Node, i.e. the CLI and
  the unit tests) a picture is not decoded at all: its texture's `image` is only its size,
  read from the PNG, JPEG, WebP or KTX2 header, and the texture keeps the file's sampler
  and transform settings. In a browser the picture is decoded as before and its bytes
  are kept beside it, a KTX2 picture's too: three's writer cannot read a transcoded
  (compressed) texture back, so its `decompressTextureAsync` hands such a texture on
  unchanged and its original bytes are written; a picture changed or made in the app (`addAsset`, flipped) has no
  known bytes and is drawn and encoded by three as before. `data:` buffers are decoded by
  the reader itself. The writer puts the GLB together itself, so saving needs no canvas
  and no `FileReader` (jsdom's, installed by other CLI tools, does not matter). Acceptance:
  `a textured GLB opens and saves in Node with the same picture bytes`, `a glTF with data:
buffers opens in Node`, `a KTX2 picture without a renderer is written back unchanged`
  (`packages/scene3d-core/tests/io-node.test.ts`), `a KTX2 texture read with a transcoder is
written back unchanged` (`tests/io-ktx2-save.test.ts`), `a textured GLB opened as a document
saves with the same picture bytes` (`tests/doc-textures.test.ts`), `a model3d apply on a
textured library-style model keeps its textures` (`packages/cli/tests/model3d-textures.test.ts`).
- **Decoders.** `./io` reads the glTF's JSON first and loads exactly the decoders its
  `extensionsUsed` and `extensionsRequired` list; a file without compression loads none.
  Each is three.js's own (`three` 0.187.0, unmodified) and its own lazy chunk; their files
  are emitted by the web build from three's `new URL(…, import.meta.url)` references into
  `assets/` with content-hashed names, so they come from our own origin, the service
  worker keeps them like every other built file, and the installed app's full offline
  copy holds them:
  - **meshopt** (`EXT_meshopt_compression`, `KHR_meshopt_compression`):
    `libs/meshopt_decoder.module.js` (meshoptimizer, MIT, WebAssembly inlined), a dynamic
    import.
  - **Draco** (`KHR_draco_mesh_compression`): `DRACOLoader` with the glTF build of the
    decoder (`libs/draco/gltf/draco_wasm_wrapper.js` and `draco_decoder.wasm`, Google,
    Apache-2.0; `DRACO_GLTF_CONFIG`). In the browser it decodes in three's `blob:`
    worker (the app's CSP allows `worker-src blob:` and `'wasm-unsafe-eval'`); where there
    is no `Worker` (Node: the CLI and the unit tests) the same worker code runs in the
    calling thread, reading the decoder files from disk. **CLI packaging:** the bundled
    CLI's chunks are not where three's relative `new URL(…)` references point, so
    `packages/cli/build.mjs` copies the two files to `dist/draco/` as it copies its other
    WebAssembly files, and the CLI sets `dracoFiles` of `./io` to them (`dist/draco/`
    beside the bundle, three's own in a checkout) before it opens a scene. Acceptance:
    `a Draco-compressed GLB reads through the CLI source entry`
    (`packages/cli/tests/model3d-textures.test.ts`) and `a Draco-compressed GLB reads
through the bundled CLI` (`packages/cli/tests/startup.test.ts`).
  - **KTX2/Basis** (`KHR_texture_basisu`): `KTX2Loader` with the Basis Universal
    transcoder (`libs/basis/`, Binomial, Apache-2.0), which needs a renderer to pick the
    GPU format: `loadModel(bytes, name, { renderer })` takes the view's `WebGLRenderer`.
    Without a renderer a required KTX2 texture is left blank and named in `missing`, as
    an outside picture is; an optional one falls back to the file's other picture.
    `SceneView.renderer` is that renderer (public, read-only). The viewer makes its view
    first (`new SceneView()` shows an empty `root`), reads the model with the view's
    renderer, adds it to `root` and calls `resetView()`, which measures the scene again.
    `SceneDoc.open(bytes, name, { renderer })` and `addAsset(bytes, name, { renderer })`
    pass it to `loadModel`. The editor adds models with its view's renderer; it opens its
    file before its view exists, so a file whose glTF lists KTX2 is read with a renderer
    of its own (`transcoder()` of `./view`), disposed right after (without WebGL the
    textures stay blank and named). Acceptance: `opening and adding a model pass the
renderer to the reader` (`packages/scene3d-core/tests/doc-renderer.test.ts`), `reads the
model with the view renderer and frames it` (`packages/viewer-model/tests/viewer.test.ts`),
    `a file with KTX2 textures opens with a renderer made for it, then let go` and `a model
added to the scene is read with the view's renderer` (`apps/scene3d/tests/ktx2.test.ts`).
  - A decoder that cannot load stops the file with `ModelError` code `decoder` and the
    decoder's name (`Draco`, `meshopt`, `KTX2`).
  - Licences: the decoders' texts are supplements of `three@0.187.0` in
    `tools/web-notices/provenance.json`, so `licenses/THIRD-PARTY-NOTICES.txt` carries
    them; NOTICE.md names them under 3D models.

Acceptance (`packages/scene3d-core/tests/doc*.test.ts`):

- `a new document adds every primitive resting on the ground`
- `each operation undoes and redoes to the same described tree`
- `a value nobody changed keeps its full precision, and undo brings back the exact one`
- `a batch with a bad operation changes nothing and names the operation`
- `move keeps the world transform under a new parent`
- `set rebuilds a primitive's geometry from its parameters`
- `a saved document opens with the same tree, parameters, materials, lights and cameras`
- `a saved primitive is plain geometry to a reader that ignores extras`
- `writes schema 1 scene extras`
- `opens legacy scene extras with their settings and editable nodes`
- `opens a newer major as the file's own geometry` (and reports it through `onNewer`)
- `a newer major scene opens read-only and asks the shell for the newer-file notice`
  (`apps/scene3d/tests/save.test.ts`)
- `reports a newer minor and opens its known scene settings`
- `a newer minor scene asks the shell for Save As` (`apps/scene3d/tests/save.test.ts`)
- `a GLB without extras opens as model nodes, lights and cameras`
- `an OBJ and an STL open as one model node`
- `an operation that passes the triangle limit is rejected`
- `undoing every kept step after more than 100 edits leaves the document dirty`
- `a running save leaves the nodes' data and the ambient light in the scene`
- `the viewer reads and saves through core as before` (`packages/viewer-model/tests/`, unchanged tests still pass)

Acceptance (`packages/scene3d-core/tests/io-decoders.test.ts`; fixtures written by
`tests/fixtures/make-compressed.mjs`):

- `a meshopt-compressed GLB opens with the same triangles`
- `a Draco-compressed GLB opens with the same triangles`
- `a file without compression loads no decoder`
- `a KTX2 texture without a renderer is left blank and named`
- `a decoder that cannot load is named in the error`

## Parametric objects (`./recipe`)

A parametric object is a **recipe**: plain JSON that names parameters and builds parts
from primitives, groups, repeats and CSG. It is the "code" the AI writes. It is data, not
JavaScript: nothing a model or a file provides is ever executed.

```json
{
  "name": "Table",
  "params": [
    { "id": "width", "label": "Width", "value": 1.2, "min": 0.4, "max": 3, "step": 0.05 },
    { "id": "depth", "label": "Depth", "value": 0.7, "min": 0.3, "max": 2, "step": 0.05 },
    { "id": "height", "label": "Height", "value": 0.72, "min": 0.3, "max": 1.2, "step": 0.01 },
    {
      "id": "leg",
      "label": "Leg thickness",
      "value": 0.05,
      "min": 0.02,
      "max": 0.15,
      "step": 0.005
    }
  ],
  "materials": { "wood": { "color": "#b5894f", "roughness": 0.7 } },
  "parts": [
    {
      "shape": "box",
      "size": ["width", 0.04, "depth"],
      "position": [0, "height - 0.02", 0],
      "material": "wood"
    },
    {
      "repeat": 4,
      "as": "i",
      "part": {
        "shape": "box",
        "size": ["leg", "height - 0.04", "leg"],
        "position": [
          "(i % 2 * 2 - 1) * (width / 2 - leg)",
          "(height - 0.04) / 2",
          "(floor(i / 2) * 2 - 1) * (depth / 2 - leg)"
        ],
        "material": "wood"
      }
    }
  ]
}
```

- **Parameters:** `id`, `label`, `value`, `min`, `max`, `step?`; a parameter with
  `"integer": true` takes whole numbers. At most 24.
- **Parts:** a part is one of
  - a shape: `box` (`size`), `sphere` (`radius`), `cylinder` (`radius`, `height`,
    `radiusTop?`), `cone` (`radius`, `height`), `torus` (`radius`, `tube`), `capsule`
    (`radius`, `height`), `prism` (`sides`, `radius`, `height`), `lathe` (`points`: a
    profile of `[radius, y]` pairs turned around Y), `extrude` (`points`: a closed
    outline of `[x, z]` pairs, `height`), each with `segments?`;
  - `{ "group": [parts] }`;
  - `{ "repeat": count, "as": "i", "part": part }` (the index runs from 0);
  - `{ "csg": "union" | "subtract" | "intersect", "parts": [parts] }`: the first part,
    with every later one joined to it, cut from it, or intersected with it;
  - `{ "if": expression, "part": part }`: kept when the expression is not 0;

  and every part takes `position?`, `rotation?` (degrees), `scale?`, `material?` (a name
  from `materials`, or a material object) and `name?`. A shape is centred on its
  `position` (a torus lies flat, a capsule's `height` is overall, an extrude runs from
  `-height/2` to `height/2`); a lathe profile's `y` is used as given. Parts inside a
  group, repeat, if or csg take the material of the part around them unless they set
  their own; a csg result takes the csg part's material. `as` defaults to `i`.

- **Spinning groups** (2026-11-13, for the windmill): a top-level group part may take
  `spin: { axis: 'x' | 'y' | 'z', rpm: <number or expression> }`. The build keeps it as
  an object of its own (a `Group` named after the part, `"Spin"` without a name, holding
  one mesh per material, its pivot at the part's `position`), not merged with the rest,
  and records `{ axis, rpm }` and its rest rotation in its `userData.gdSpin`. Core's
  `Player` poses it from the timeline time, with no keys, the same at every seek: the
  angle at `t` is `360° × turns × t / duration`, where `turns` is `rpm × duration / 60`
  rounded to a whole number (at least 1 when `rpm` is not 0, negative turning the other
  way), so the scene's loop has no jump; at time 0 it is at rest. It turns wherever the
  Player plays the scene: the editor's timeline, Export video and a 3D clip in the Video
  editor and its MP4 (a GLB with a spinning group that turns counts as moving,
  `modelMoves`, and loops over the scene clip's length: the saved group's `extras.gdSpin`
  carries the speed worked out, and at 0 rpm it is still, so a video shows the poster;
  test `a spinning group moves only when its speed is not 0`). A GLB on its own does not carry
  it: an exported website's 3D element (and a video's HTML and HyperFrames exports), a
  PowerPoint 3D model and other glTF viewers show the group at rest. The
  check refuses `spin` on any part that is not a top-level group, an axis that is not
  `x`, `y` or `z`, and an `rpm` that is not a number or an expression (tests `a spin is
checked: a top-level group, an axis and an rpm`, `a spinning group is built as its own
object at its pivot`, `the Player turns a spinning group by the timeline time`, `the
windmill is one node whose rotor follows the hub height and turns`, `a video counts a
spinning windmill as moving and loops it over the scene`).
- **Expressions:** every number may be a number or a string expression over the
  parameters and the enclosing repeat indices: `+ - * / %`, brackets, unary minus,
  comparisons (`< <= > >= == !=`, giving 1 or 0), and the functions `min max abs sign
floor ceil round sqrt pow sin cos tan atan2 clamp lerp` with the constant `pi`
  (trigonometry in degrees). Our own small parser; no `eval`, no `Function`.
- **Building:** `buildRecipe(recipe, values?)` gives an `Object3D` (a group of meshes;
  parts that share a material are merged into one mesh). It is deterministic. Values are
  clamped to each parameter's range (integers rounded); missing ones take their default
  (`recipeParamDefaults(recipe)`). `validateRecipe(recipe, values?)` returns the problems
  (`{ path, message }[]`, empty when the recipe builds) without loading CSG, for the AI
  tool to check a recipe before applying it.
- **Material overrides** (2026-11-13, for the sample scenes): a `material` op on a recipe
  node recolours the slot named (a recipe material's name, as `slots` lists them), or
  every slot, without touching the recipe: the recipe stays the gallery's own JSON, and
  the node keeps the override (`materials: { <slot>: spec }`, merged op after op) beside
  it. A rebuild (a `set` of its parameters, opening the file) gives the new meshes the
  overridden slots' materials, so a recoloured table keeps its colour at any width. It is
  one undo step like any op, and is saved in the node's `extras.gladoffice` (`materials`).
  Test `a recipe node takes a material override that survives rebuilds, undo and a save`.
- **CSG** uses `three-bvh-csg` with `three-mesh-bvh` (both MIT), imported only when a
  recipe has a `csg` part, so they are in nobody's first open. The result's T-junctions
  (vertices on a neighbour's edge) are split so it is a closed mesh.
  `three-bvh-csg` 0.0.18 has no `exports`, so Node would load its UMD `main`, which
  requires three's deprecated CommonJS entry (a `THREE_CJS_DEPRECATED` warning, and in
  the CLI bundle a CommonJS-wrapped three that esbuild cannot tree-shake: the `model3d`
  chunks were 3.3 MB instead of 2.1 MB). The CLI's esbuild options and the vitest
  configs of `packages/scene3d-core` and `packages/cli` alias it to its ES source
  (`three-bvh-csg/src/index.js`, its `module` entry), so it imports the one three the
  core uses. Acceptance: `CSG runs on the same three module as the document`
  (`packages/scene3d-core/tests/io-node-three.test.ts`), `CSG is bundled on the same three
module as the document` (`packages/cli/tests/model3d-bundle.test.ts`). Every CSG still
  logs three-mesh-bvh's deprecation of `maxLeafSize`, which `three-bvh-csg`'s own `Brush`
  passes (not an option of ours); it goes when an upstream release passes
  `targetLeafSize`.
- **Limits and errors:** 2,000 parts after repeats, repeat count 500, nesting depth 16,
  200,000 triangles, expression length 200 characters. An error names the path of the
  part (`parts[1].part.size[0]`) and the reason, so the AI can fix its recipe. A value
  that is not finite, or a size that is not positive, is an error.
- **Gallery:** built-in recipes the Add menu offers and the AI reads as examples
  (`src/recipe/gallery/`, one JSON file each): table, chair, shelf, stairs, door frame,
  window wall, house, fence, gear, vase, bottle, mug, tree, rock pile, podium, arch,
  picture frame, lamp, bench, pipe elbow, and for slides and websites laptop, phone, bar
  chart, trophy, signpost, crate, barrel, street lamp, car, bookcase, and for the sample
  scenes (New from template) potted plant, cactus, sailboat, rocket, lighthouse, windmill,
  sofa, desk, teapot, bicycle: forty in all. The sample-scene ten are low-poly (few flat
  primitives, three to five materials) and each has one or two sliders that change its
  character, not only its size (leaf count and pot taper, arms, sail count, stages and
  fins, stripes, blade count, seats, drawers, belly and spout, frame size and step-through).
  The windmill's sails are one spinning group named `Rotor` at the hub (`spin` about z,
  its speed the Sails speed slider, −30 to 30 rpm, negative turning the other way), so one windmill node turns its sails and they
  follow the hub height. Each has a name key
  for translation (`recipeDoorFrame` for `door-frame`). `galleryList()` lists ids and name
  keys without loading a recipe; `loadGalleryRecipe(id)` imports one file.
- **Authoring guide** for the AI and the CLI: `packages/scene3d-core/src/recipe/GUIDE.md`
  (the format, the rules, two worked examples), kept short; `recipeGuide()` gives its text.

Acceptance (`packages/scene3d-core/tests/recipe*.test.ts`):

- `expressions follow precedence, brackets, functions and repeat indices`
- `an expression with an unknown name, a bad token or too many characters is an error with its path`
- `the table recipe builds a top and four legs that follow width, depth and height`
- `a repeat inside a repeat sees both indices`
- `a subtract cuts a hole: fewer cubic metres, a closed mesh`
- `a recipe without CSG never imports the CSG module`
- `a recipe past the part, repeat, depth or triangle limit is an error`
- `every gallery recipe builds at its default, minimum and maximum values`
- `building a recipe twice gives the same geometry`

## Rendering a picture (`./render`)

```ts
renderPicture(source: RenderSource, {
  width, height, format: 'png' | 'jpeg' | 'webp',
  background?: 'scene' | 'transparent', samples?, ground?
}): Promise<Picture> // { bytes, mimeType, extension, width, height }

interface RenderSource { // SceneDoc satisfies it
  root: Scene | Object3D
  camera?: Camera | null // the active scene camera, or the current view camera
  background?: string // #rrggbb
  ambient?: number
  ambientColor?: string
}
```

It draws the scene from the camera the caller passes (the editor passes the render
camera, or its current view camera when the scene has none; without any, the scene is
framed as the viewer's Reset view does) on an off-screen `WebGLRenderer` with its own
canvas, and returns the picture's bytes, read with `toBlob` or `convertToBlob` in the
same task as the draw. Width and height are 16 to 8192 pixels and are limited by the
device (`MAX_RENDERBUFFER_SIZE`, `MAX_VIEWPORT_DIMS`, and the drawing buffer the browser
really gives); a larger request is a `RenderError` with the code `size` and the `limit`.
Other codes: `transparent-jpeg`, `format` (unknown, or the browser cannot write it),
`samples`, `webgl` (no WebGL).

- **Antialiasing** is the context's multisampling: `samples` 0 turns it off; any other
  value (default 4, at most 16) turns it on and the browser picks the count.
- **Shadows** are on for the render and for the editor's "Rendered" shading: PCF shadow
  maps with a blur radius (three.js 0.187 removed `PCFSoftShadowMap`). Every mesh casts and
  receives shadows during the render, except see-through glass: a mesh whose every
  material is transparent with an opacity under 0.5, or has transmission, casts none, so
  a window lets the sun through (`castsMeshShadow`, `src/view/rig.ts`; the same in the
  view, Render image and an exported website's 3D clip; test `a glass pane lets the sun
through and an opaque pane casts`, 2026-11-13); a light casts them when its own `castShadow` is on
  (the Light panel's "Casts shadows"). Every casting light is fitted to the scene for
  the render and the Rendered shading alike (`shadowFit`, `src/view/rig.ts`, shared by the
  view and the render): a directional light's box camera around the scene; a spot light's
  and a point light's near and far planes around the scene from the light (three.js sets
  a spot light's field of view from its cone, a point light's cube from its six faces).
  A directional or spot light gets the rig's 2048-texel map, a point light 1024 texels
  per face (it draws six); each a depth bias of −0.0005 and a normal bias of the scene
  radius / 400. A light's own 512-texel default gave a scene's own sun soft or striped
  shadows and a spot or point light heavy acne (the sample scenes, 2026-11-13). The blur
  radius is 1.5 texels: three.js's PCF takes five samples
  rotated by per-pixel noise, so a radius of 4 drew a speckled band where a shadow meets
  the object casting it (a cube on a plane, the final browser check, 2026-11-12); at 1.5
  the contact edge is clean and the shadow stays soft, with no gap under the object.
- **Lights:** the scene's own lights, plus the scene's ambient light; a scene without a
  light gets the neutral rig (sky and ground light, a key light over the camera's
  shoulder that casts a soft shadow). The ambient light alone does not count as a light,
  so a scene with no light node renders with the rig as the viewport shows it (it rendered
  far darker, 2026-11-13); the ambient light is drawn once: the source's `ambient` is added
  only when the root shows no ambient light of its own (the editor's document holds it)
  (`stageLights`, `src/render/stage.ts`; test `a scene with only its ambient light gets the
viewport's rig, and the ambient once`).
- **Look:** Neutral tone mapping (Khronos PBR Neutral) and sRGB output. Neutral keeps base
  colours as the user picked them, so a product's colour matches its swatch, and only
  rolls off highlights; ACES shifts and darkens colours.
- **Background:** the scene's background colour (or white); `transparent` clears to
  nothing. Transparent backgrounds are PNG or WebP only.
- **Ground shadow** (`ground: true`): an invisible plane at the scene's floor that shows
  only the shadows falling on it, for pictures placed on slides and pages.
- Helpers (grid, axes, light and camera helpers, the gizmo, selection boxes, and anything
  with `userData.gdHelper`) are never drawn.
- The document is not changed: shadow flags, helpers' visibility, the background and the
  temporary rig and ground are set and restored around the draw.

In the editor: **Render image** opens a small dialog (`apps/scene3d/src/render/`,
loaded on use; size presets 1920 × 1080, 1080 × 1080, 1080 × 1920, 3840 × 2160 and
custom; format; transparent background, off and disabled for JPEG; shadow on the ground;
Render shows "Rendering…" and a failure's reason) and exports the picture through the
shell (`exportFile`). `openRenderDialog({ target, strings, source, onPicture(bytes,
mimeType, extension), onClose, settings })` mounts it. During a render the dialog is
`aria-busy` and its `role="status"` line says "Rendering…", painted before the render
starts ([shell.md](shell.md), Long actions); **Cancel** and Escape stay available and
close the dialog, and the render's picture is then dropped. The dialog opens again with
the editor session's last settings (`settings`, kept by the toolbar) and gives the focus
back to where it was (the Render image button).

Acceptance: `the render size is checked against the limits`, `a transparent JPEG is
refused` (unit); `Cancel stays enabled while rendering and drops the picture`, `the dialog
remembers its last settings and gives the focus back`
(`apps/scene3d/tests/render-dialog.test.ts`); `a render of the default scene is a PNG of the asked size with the cube
in the middle` (E2E; `packages/scene3d-core/dev/render.html` renders a cube with
`renderPicture` without the app build).

## The editor (`apps/scene3d`)

One tab per scene, mounted in the shell page (`mountEditor`), with the shared File menu
and Quick access like Audio. Layout: the File row with the toolbar; the outliner on the
left; the viewport in the middle; the properties panel on the right. A message (a failed
import, a note) lies over the top edge of the viewport with a Dismiss button, so the
layout does not move. Under 900 px the
two panels become drawers opened from the toolbar.

- **Toolbar:** Add (primitives; Light: directional, point, spot; Camera; Parametric
  object: the gallery; Model from file; Model library); the tools Select (`Q`), Move
  (`W`), Rotate (`E`), Scale (`R`); snapping on and off (0.1 m, 15°); shading: Solid,
  Wireframe, Rendered; grid; views: Front, Right, Top, Camera; Frame selection (`F`);
  Render image. One row at every width: a narrow window scrolls the toolbar sideways
  instead of wrapping it (its menus are `position: fixed` under their buttons, so the
  scroll does not clip them).
- **Add frames what it adds** (owner decision, 2026-11-12): after any Add (a primitive, a
  light, a camera, a parametric object, a model from a file, dropped on the viewport or
  from the model library) the new object is selected and the view frames it exactly as
  Frame selection does (leaving a camera's view), so a small object such as the 8 cm Mug
  is not tiny. Undo removes the object and leaves the view where it is. A light or a
  camera is framed at its place. An object added without a place that would stand inside others
  goes beside them, to their right (2026-12-24); one it only touches, such as the floor it stands on, moves it nowhere. Add in edit mode leaves edit mode first, so there is one
  selection.
- **Viewport:** click selects, Shift+click adds to the selection, a click on nothing
  clears it; the gizmo follows the tool; orbit, pan and zoom as in the viewer; Delete
  removes; `Ctrl/⌘+D` duplicates; `Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z` and `Ctrl/⌘+Y` undo and
  redo; arrow keys nudge the selection by the snap step on the ground plane, Shift+arrow
  by 1 m; `Ctrl/⌘+A` selects every node (not the page's text); Escape closes a drawer,
  or else leaves a camera's view (Look through), or else clears the selection. When the
  focused element goes away (a deleted row, timeline key or menu entry) the editor takes
  the focus back, so these keys keep working. A model file
  dropped on the viewport is added to the scene; when files cannot be added, each one's
  message shows (joined with `·`), naming the file once. A gizmo drag is one undo step;
  with several objects selected the gizmo sits on the first and the others take the same
  change (moved by the same offset, turned by the same angles, scaled by the same
  factors) in the same step, as the arrow keys move them all. The background is the
  scene's background colour when one is set, else the theme's canvas colour. While the
  browser has taken the WebGL context away, the viewport shows the no-WebGL note until
  the context is back. In the narrow layout a press on the viewport closes an open
  drawer.
- **Outliner:** the tree with an icon per kind; click selects, Shift+click selects the
  rows from the last clicked one to this one, `Ctrl/⌘`+click adds or removes one row;
  the last selected row scrolls into view; double click renames; the
  eye shows and hides; drag changes order and parent; a context menu with Duplicate,
  Delete, Group, Rename, opened by a right click, Shift+F10 or the Menu key, or a touch
  held still for 500 ms (a phone has no right click; iOS sends no `contextmenu`). Up, Down,
  Home and End move between rows; Right unfolds a group, then goes to its first child, and
  Left folds it, or goes from a child to its parent (the two swap in right-to-left).
- **Menus:** a context menu (the outliner's, the timeline's key menu) opens at the pointer
  and stays inside the window, scrolling when the window is shorter than it (shell.md,
  Menus stay in the window; `packages/ui/src/menu-position.ts`).
- **Properties:** for the selection: name; Transform (position, rotation, scale; number
  fields that accept dragging; X, Y and Z share one row, shown to two decimals for metres
  and the scale and one for degrees, without spin buttons, so every value is readable;
  the value keeps its full precision until the field is edited, and a typed value is kept
  as typed, only held within the field's limits: a drag and a slider move by the step, typing
  does not round to it; a scale is 0.001 or more, from a field or the gizmo, as at 0 the
  object vanishes); Object (a primitive's sizes, or a recipe's parameters as
  sliders with number fields, from `min`, `max` and `step`); Material (colour, metalness,
  roughness, emissive colour and strength, opacity, double-sided, image: a file that
  cannot be read as a picture shows the cannot-add message); Light
  (colour, intensity, range, angle, softness; casts shadows); Camera (kind, field of view
  or size, near, far; **Look through**; **Use as render camera**). With nothing selected:
  Scene (background colour, ambient light; while the background follows the theme its
  well shows the theme's canvas colour, as the viewport does). A slider drag is one undo step.
- Every edit is one or more operations through `SceneDoc.apply`.
- **An Undo waits for a batch that is still being built** (an AI's, with a library
  model): `Undo waits for a batch of the AI that is still being built`. A drag replaces its own
  last value only: `a drag keeps a step the AI made between two of its values`.
- **A drag is one undo step** without a second kind of apply: each value of a slider or
  number drag undoes the drag's previous value and applies the new one, so the release
  leaves one step; a gizmo drag moves the node live in the view, which puts it back on
  release, and the editor applies one `transform`.
- **The editor and core:** every call into core is in `apps/scene3d/src/core.ts`. A
  recipe node's sliders read the full recipe from the node's `userData.gd.recipe`
  (`describe()` gives its name only); a slider rebuilds a recipe on release, with a busy
  note, as a CSG build can take seconds.
- **Look:** theme tokens only; the kind accent for the selected tool, the selection
  outline and primary buttons; every control has a pointer cursor and a label or a
  screen tip; the panels are reachable by keyboard. Targets (usability review,
  2026-11-13): number and text fields, selects, colour wells, check rows, panel and
  dialog buttons and the message bar's Dismiss 28 px high; the outliner's eye and
  disclosure 24 × 24; sliders a 24 px high hit area; a timeline key a 24 × 24 button
  around the same 10 px diamond; the timeline's height handle a 12 px hit area around its
  6 px line. With a coarse pointer (`@media (pointer: coarse)`, one block in
  `Scene3dEditor.svelte`) the toolbar, transport, icon and panel buttons, menu items,
  dialog buttons, outliner rows, fields, selects, sliders, check rows and colour wells are
  at least 44 px.
- **Strings:** `apps/scene3d/src/locales/en.ts` is the source; the other 20 languages are
  delegated translations ([i18n.md](i18n.md)); zh-TW is generated.

Acceptance (`apps/scene3d/tests/`):

- `adding a cube from the toolbar selects it and is one undo step`
- `Properties shows every X, Y and Z value whole`
- `a typed number keeps its full precision within the limits`
- `Ctrl+Z works after deleting the focused row`
- `Tab enters edit mode only on a selected mesh node and otherwise moves the focus`
- `Ctrl+A selects every node, Escape clears the selection, Shift+arrow nudges 1 m`
- `Escape leaves the camera view before it clears the selection`
- `adding an object frames it as Frame selection does, and undo leaves the view`
- `a new object that would stand inside another goes beside it, one undo step`,
  `a new object inside others goes beside them, right of every one it meets`
- `the outliner lists the scene and renames, hides, reorders and reparents through operations`
- `the properties panel edits transform, sizes and material as operations`
- `a recipe's parameters show as sliders within their limits and rebuild the object`
- `a gizmo drag is one undo step`
- `a gizmo drag moves, turns and scales every selected object by the same change, one undo step`
- `Render image draws the current view when the scene has no render camera`
- `the scene's background shows in the view; none follows the theme`
- `adding a light or a camera frames it`, `Add in edit mode leaves edit mode first`
- `scale stays at 0.001 or more`
- `every file that cannot be added says so, each name once`, `a material image that cannot be read says so`
- `a lost WebGL context shows the no-WebGL note until it is back`, `a press on the viewport closes an open drawer`
- `keys choose tools, delete, duplicate, undo and redo`
- `a new scene saves as GLB and opens again with the same tree`
- `Save As OBJ or STL writes a copy and the tab keeps its GLB scene`
- `a long touch press on an outliner row opens its menu`
- `Shift+click selects a range of outliner rows and Ctrl or Cmd+click toggles one`
- `the selected row scrolls into view in the outliner`
- `the Background well shows the theme's canvas while it follows the theme`
- `the message bar lies over the top of the viewport`
- `a toolbar menu shows under its button outside the scrolling toolbar`
- `the outliner menu opens at the pointer inside a page that starts 64 px down`,
  `a context menu near the bottom or the right edge flips or moves inside the window`
- `every string has a key in every language`

E2E (`e2e/web/scene3d.spec.ts`): `a new 3D scene gets a cube and a light, saves as GLB
and opens again`, `a GLB opens in the viewer and Edit in 3D editor opens it in the
editor`, `a parametric table follows its width slider`, `Render image exports a PNG`,
`adding the small Mug frames it`.

## Model library (`packages/model-library`)

A library of **CC0** models, like the image library. Only CC0 (public domain
dedication): no CC-BY, no "free with credit", no licence of the publisher's own, nothing
unclear. Every model's source is recorded. Sources (2026-11-12): **Kenney** (each kit's
`License.txt` says Creative Commons Zero) and **Poly Haven** (polyhaven.com/license: every
asset CC0), and **our own models** (owner, 2026-11-29: a bowl for the Bowl Library deck):
the `gladoffice-originals` pack, made by our own code (`tools/model-library/sources/gladoffice.mjs`,
`import.mjs gladoffice`: pure functions that write the same GLB bytes every run, from no
outside model, picture or scan) and dedicated to the public domain with CC0 1.0 like the rest
of the library (`licences/gladoffice-originals.txt`), source `gladoffice`, author GladOffice.
The first is the **stoneware bowl** (`gladoffice-originals-stoneware-bowl`): a lathe of a
thrown bowl's profile (0.36 m across, 0.16 m tall, a ring foot, a rounded lip, faint throwing
rings), the unglazed clay of the foot and a deep blue glaze after the namako glazes, coloured per vertex (breaking
to the body's iron at the rim, pooling deeper in the well, beading at its lower edge, seeded
pale runs down the wall), under 400 KB. Acceptance (`tools/model-library/tests/gladoffice.test.mjs`):
`the stoneware bowl is our own lathe: the same bytes every run, clay and glaze, a hollow bowl
standing on its foot`. **Quaternius is left out:** its pack pages still link CC0, but its licence page
(Quaternius Asset License 1.0, updated 2026-08-28) applies to its assets "regardless of the
site" they come from and forbids redistributing them "as a standalone asset, asset pack,
stock file, template, or similar product", which a model library is; its downloads are
Google Drive folders. Unclear, so out until the owner decides otherwise.

- **Package:** `packages/model-library`, Apache-2.0 code, DOM-free, no dependency:
  - `catalogue.json`: `{ version: 1, categories, packs, models }`. A model: `id`,
    `name` (English), `tags` (English, lower case), `category`, `source` (`gladoffice`, `kenney`,
    `polyhaven`), `pack` (a pack id), `sourceId` (the file or asset name at the source),
    `sourceUrl`, `author`, `licence: "CC0-1.0"`, `file` (`models/<id>.glb`), `bytes`,
    `triangles`, `size` (bounding box `[x, y, z]` in metres, Y up), `thumb`
    (`thumbs/<id>.webp`). A pack: `id`, `name`, `source`, `url`, `licence: "CC0-1.0"`,
    `licenceFile` (`licences/<pack>.txt`, the pack's own licence text as downloaded),
    `downloaded` (date). Ids are `<source>-<pack short name>-<model name in kebab case>`
    and never change, so translated names can be keyed by them. The Poly Haven importer
    corrects source spellings in English tags, keeping compounds such as "old-fashioned"
    and "fruit bowl" as single tags.
  - Categories, in display order: `furniture`, `office`, `electronics`, `kitchen`,
    `food`, `buildings`, `street`, `nature`, `vehicles`, `space`, `people`, `animals`,
    `props`, `shapes`.
  - `SOURCES.md`: per pack its name, URL, licence, where its licence text is kept, the
    download date and the number of models taken, and the packs looked at and left out
    with the reason. Written by the import tool from the catalogue.
  - `licences/<pack>.txt`: each pack's licence text (Kenney's `License.txt`; Poly Haven's
    licence page as text with its URL and date).
  - API (`src/index.ts`): `loadCatalogue(lang?)` (lazy: a dynamic import of
    `catalogue.json`, its own chunk, fetched once; names and tags in `lang`, below),
    `localise(catalogue, translations)`, `search(catalogue, { query, category, source })`,
    `modelUrl(entry)`, `thumbUrl(entry)`, `modelFilesBase()`. Search: every word of the
    query must match the start of a word of the name, a tag, the category or the pack
    name (a script without spaces matches anywhere); ranked name, then tags, then category
    and pack; ties keep the catalogue order (id order). An empty query lists all.
  - **Names and tags in 21 languages.** The catalogue's names and tags are English;
    `translations/<lang>.json` holds the 19 translated languages, each an object of
    `license`, `names` (`{ "<id>": "…" }`), `source` (`{ "<id>": "<hash>" }`) and `tags`
    (`{ "<English tag>": "…" }`), keys sorted. `source` is the first 12 hex digits of
    the SHA-256 of the English name a translation was made from, so a renamed model is
    translated again (a tag is keyed by its English, so it cannot go stale). zh-TW is
    generated from zh by `tools/zh-tw.mjs` (an optional source: the file is git-ignored
    and appears once `zh.json` exists; no interface word fixes, as for template text).
    A missing name or tag falls back to English.
  - `loadCatalogue(lang?)`: the catalogue, and for a language other than English its
    `translations/<lang>.json` (a dynamic import per file, its own chunk, fetched once per
    language, only when the browser or an agent asks for that language: never in anybody's
    first open). `localise(catalogue, translations)` gives entries whose `name` and
    `tags` are in the language, with the English kept in `en: { name, tags }` for
    matching; outside Vite (the CLI bundle) there are no translation chunks and the
    catalogue stays English.
  - Search matches every word of the query against the localised and the English name
    and tags (the same rules: start of a word, any case, Latin accents dropped; a script
    without spaces matches anywhere), so a French user finds the armchair by "fauteuil"
    and by "armchair".
  - **Names first** (libraries.md, 10, Search order; owner decision, 2026-12-02): the
    models the query names come first, by the shared name tiers over the localised and the
    English name (the name is the query, starts with it at a word boundary, or holds every query word as a whole word), then the rest in the ranking above. Only the order changes; `search` does it, so
    the browser, the agents' `scene_library_search` and the CLI's `model3d_library_search`
    list them so, before their limit. The in-app agent searches the names of the editor's
    language at the time (`ownLibrary`), as the browser does. The scene list keeps its
    order. Acceptance (`packages/model-library/tests/search.test.ts`): `the model the query
names comes first`, `names first changes only the order of the models`, `an agent's query
in a language searches that language's names`; `searches the names of the editor's
language now` (`apps/scene3d/tests/agent.test.ts`).
  - **Any language** (libraries.md, 9, Search in any language): a word of any lexicon
    language finds models too. `search(catalogue, { query, positions })` takes the query's
    positions; a model the words above do not find is found when each position matches
    the name, a tag, the category or the pack name through its typed words or English
    concepts (the same rules), after the other hits and ranked the same way among
    themselves (`rankEntries`). The browser and the scene list ask for the positions on
    their first search (`watchQueryPositions`); the scene list's search is
    `searchScenes(scenes, query, positions?)`: every word starts a word of the name or a tag
    (English ones too), in the list's order, then the positions' hits. The agents'
    `scene_library_search` keeps the words alone. Covered: the English tags that are
    lexicon concepts (models 538 distinct, 59 %, every model with one; scenes 70, 81 %,
    every scene; libraries.md, 9). Acceptance (`packages/model-library/tests/search.test.ts`):
    `with a French interface the model library finds models for a Chinese word`,
    `a cross-language hit comes after the hits of the query's own words`;
    (`packages/model-library/tests/scenes.test.ts`)
    `with a French interface the scene list finds scenes for a Chinese word`.
  - **Pending languages:** `translations/pending.json` (`{ "pending": [<lang>…] }`,
    sorted) names the languages not translated yet. The unit test checks every other
    language is complete and fresh, and is reported as skipped for a pending one; a
    pending language that is complete fails until it leaves the list (`merge` takes it
    off).
  - **Translation tool** (`tools/model-library/translate.mjs`, run by the lead, never at
    runtime; the translations themselves are delegated as for every text, i18n.md):
    `export <dir>` writes `<dir>/<lang>.json` per language with something to do (the
    rules, the glossary of i18n.md and `entries`, each with `kind` (`name` or `tag`),
    `id`, `en`, a name's `category`, a tag's `models` (a few that carry it), a stale
    name's `previous` translation and `translation: null`: only names and tags missing
    or stale); `merge <dir>`
    checks every batch (every entry translated, no empty text, at most 60 characters,
    a name left as its English only when that is a plausible word of the language) and
    writes the files sorted and formatted, then `tools/zh-tw.mjs`; `check` exits 1 when
    a language not pending lacks a name or tag, has a stale one, or holds an id or tag
    the catalogue does not have.
- **Files:** each model is one self-contained GLB (buffers and textures inside; textures
  at most 1024 px, PNG, JPEG or WebP as the source had them; no Draco, meshopt or Basis,
  so no decoder is needed), at most 2,000,000 bytes in phase 1. Thumbnails are 256 × 256
  WebP rendered from the GLB with the repository's three.js in headless Chromium by the
  import tool.
- **Where they live (storage decision, 2026-11-12):** exactly like the template pictures
  and the hosted fonts ([architecture.md](architecture.md), Large files outside git):
  - The GLBs and thumbnails are in `packages/model-library/files/` (`models/<id>.glb`,
    `thumbs/<id>.webp`), which git ignores. `tools/packs/` packs that folder as a third
    group, `models` (`models-YYYYMMDD-NN.tar`), pinned in `packs.json` like `img` and
    `fonts`; `bun run assets:fetch` brings them, `bun run assets:pack` packs new ones,
    `bun run assets:upload` prints the release uploads, and `bun run check:binaries`
    rejects a commit that adds a file of the folder to git. The catalogue, `SOURCES.md`
    and the licence texts are in git. The CLI outside a checkout (a copied `dist/`)
    finds the files through `GLADOFFICE_MODEL_LIBRARY` (the folder holding `models/`),
    and its `library:models` error names that variable, as the music library's names
    `GLADOFFICE_MUSIC_LIBRARY` (second trial, 2026-12-11: neither error gave a hint).
  - Served like the music library ([music-library.md](music-library.md), Served files):
    every build copies `files/` beside the template files, into their `models/` folder:
    `dist-tmpl/models/` on the template site (`https://tmpl0.gladoffice.com/models/`) with
    `GLADOFFICE_TEMPLATES_URL`, else `dist/templates/models/`. The template site's
    headers (CORS `*`, CORP `cross-origin`), its file limit (about 600 files for 300
    models) and the service worker's template cache (stale-while-revalidate: a model
    used once loads again offline) apply as for templates. Dev servers and unit tests
    read the package's own `files/` (a `/@fs/` URL under a dev server). `modelUrl` and
    `thumbUrl` (`src/files.ts`) are the one place a build turns a library file into a URL;
    nothing ever names a third-party host.
  - Large files on R2 later: when models outgrow 2 MB or the template site's file limit,
    `modelFilesBase()` takes its own site variable, as the picture sites did; the
    catalogue's relative paths stay.
  - **What the owner does to host them (nothing is uploaded or deployed by the import
    tool):** run `bun run assets:upload --run` to attach the new `models-*.tar` pack to
    its `assets-YYYYMMDD` release (until then `bun run assets:fetch --from <dir>` reads
    the packs from a local folder laid out `<dir>/<tag>/<pack>`), then deploy the
    template site as usual: its `models/` folder comes with it.
  - **Required** (67 MB, decision 2026-12-23): a build without the model files refuses, and
    while a new models pack is not uploaded, `bun run assets:fetch` fails without
    `--from <dir>`. A dev server and the tests do without them (the library browser shows
    that the library is not available).
    `bun run assets:fetch --group models --from <dir>` fetches the models alone (a
    checkout without the pictures). Test: `refuses to build without the SVG asset library,
the model library or the AI fill model` (`apps/web/tests/packed-files.test.ts`).
- **Import tool** (`tools/model-library/`, Node, run by a developer, never at runtime):
  `node tools/model-library/import.mjs kenney [<kit>…]`, `… polyhaven [--limit <n>]`,
  `… thumbs [--limit <n>] [--max-load <l>]` (headless Chromium on 127.0.0.1:4890; it
  waits while the 1-minute load is over 30, and keeps the thumbnails it has), `… sources`. Per source it downloads the official files
  (Kenney: the kit's zip through kenney.nl's download link; Poly Haven: the public API's
  1k glTF with its textures), one request at a time with a generic User-Agent,
  resuming instead of downloading again, and stops on HTTP 403 or 429. It checks the
  licence text says CC0 (and no attribution clause) before taking anything, packs each
  model into one self-contained GLB (`tools/model-library/lib/glb.mjs`, our own packer,
  no dependency), refuses Draco, meshopt, Basis, textures over 1024 px and files over
  the limit, measures triangles and the bounding box, writes the catalogue entry and
  `SOURCES.md`. Which models of a kit are taken, with their names, tags and category,
  is data in `tools/model-library/picks.mjs`. Downloads and working files stay outside
  the repository (`GLADOFFICE_MODEL_LIBRARY_WORK`, default `../tmp/model-library/` beside
  the checkout); the original archives are kept there.
  The packer's tests: `node --test tools/model-library/tests/glb.test.mjs`.
- **Browser** (`apps/scene3d/src/library/`, loaded on first use): the catalogue in the
  interface language (tiles, screen tips, search and the add messages use the localised
  names; a live language switch while it is open loads the names of the new language);
  search by name and tag, filter by category and source (each choice with its count for
  the other filters and the query), 60 thumbnails at a time and more on scroll; a click adds the model at
  the view's centre on the ground as one undo step.
  - `browser.ts` exports `openLibrary(controller, { at?, target? })` (the toolbar's
    Model library…; `at()` is the view's `groundCenter()`, the origin without a view),
    `openLibraryBrowser({ target, strings, lang, onPick(entry, bytes), onClose })` and
    `addLibraryModel(doc, entry, bytes, at, { id?, name?, label? })`: `doc.addAsset`, then
    one `add` of a `model` node named after the entry whose lowest point (the GLB's
    accessor bounds through its node transforms) rests on the ground at `at`; `addAsset`
    is no undo step, so this is one.
  - Each tile: the thumbnail (lazy), the name, and a screen tip with the source, "CC0",
    the triangles and the size in metres. CC0 needs no credit: nothing is written into
    the user's file.
  - Keys: the search box first; in the grid one tile is in the tab order, arrow keys move
    (Up and Down by a row), Home and End jump, Enter adds; Escape closes.
  - A click fetches the GLB from `modelUrl(entry)` (never another host) with a progress
    bar; a failed fetch says so and the browser stays open.
  - The files not served (the models pack not published: the first model's thumbnail or
    GLB does not answer) → one plain sentence that the library is not available, no
    tiles. A single missing thumbnail shows an empty tile picture, never a broken image.
- **Agents:** `searchForAgent(query, limit = 20, lang?)` (`src/agent.ts`; DOM-free;
  English names unless `lang` is given) answers
  the agent's library search (`model3d_library_search`, through the editor's `library`
  hook): the same search, at most 100 hits of `{ id, name, category, size, triangles }`.
- Phase 1 target: about 300 models (Kenney kits first, then Poly Haven models whose 1k
  GLB fits the size limit), chosen for slides, websites and product scenes.

Acceptance (`packages/model-library/tests/`): `every catalogue entry is CC0 with a source
URL and an existing pack in SOURCES.md`, `search finds models by name, tag and category`,
`every catalogue file path and thumbnail path is unique and well formed`;
(`apps/scene3d/tests/library.test.ts`) `a library model is added on the ground as one
undo step`, `the library browser stays out of the editor's first open`;
(`packages/model-library/tests/search.test.ts`) `an agent search answers id, name,
category, size and triangles, best first, within the limit`,
`corrected English tags find the corresponding Poly Haven models`; (`packages/model-library/tests/`)
`a localised catalogue falls back to English where a name is missing`, `search finds a
model by its localised name and by its English name`, `the translation files hold only
catalogue ids and tags`, `a stale translation is exported again`, `every catalogue id and
tag is translated in every language not pending`; (`tools/model-library/tests/translate.test.mjs`)
`merge refuses an untranslated, empty or overlong entry`, `merge writes sorted files and
takes a complete language off the pending list`, `check fails on a missing translation
outside the pending list`; (`apps/scene3d/tests/library-browser.test.ts`) `the library
browser shows names in the interface language`.

## New from template (scene templates)

Owner decision (File › New from template in every editor, shell.md, New and Open with),
applied to the 3D editor 2026-11-12. The 3D editor has a list of ready-made **sample
scenes**; File › New from template… opens it, and a chosen scene opens as a new, untitled
3D scene. The machinery is the model library's (above), which already serves GLBs with
thumbnails, packs, translations and a browser; the artboard template gallery is not used
(it holds `.glad` layouts, not 3D scenes).

- **(a) Folder.** `packages/model-library`: the list is `scenes.json` beside
  `catalogue.json` (in git); the files are `files/scenes/<id>.glb` and
  `files/scene-thumbs/<id>.webp` (git-ignored, in the `models` pack group with the
  models). The samples line adds files there and entries to `scenes.json`.
- **(b) Stored format: a GLB as the 3D editor saves it** (`extras.gladoffice`: scene
  settings, render camera, scene clip keys, clip settings, recipe nodes with their
  parameters). Opening a sample is opening that file, so a sample is exactly what the
  editor makes and keeps editable (recipes keep their sliders), with no build step and
  no second format to keep in step; it is authored in the 3D editor or through the CLI
  (`model3d_create`/`model3d_apply`, then Save). Recipe JSON plus scene ops built at build
  time was rejected: a second pipeline for what Save already writes.
- **(c) List entry** (`scenes.json`: `{ version: 1, categories, scenes }`). A scene: `id`
  (`scene-<kebab-case name>`, never changes), `name` (English), `tags` (English, lower
  case), `category`, `author` (the model and effort that made it, as templates and the
  music library name theirs, e.g. `Claude Opus 5.5`), `licence: "CC0-1.0"`, `file`
  (`scenes/<id>.glb`), `bytes`, `triangles`, `animated` (it has scene keys or a playing
  clip), `sources` (every model it embeds that the scene did not make itself: `{ model:
"<model library id>", licence: "CC0-1.0" }` or `{ url: "https://…", licence:
"CC0-1.0" }`; empty when it embeds none), `thumb` (`scene-thumbs/<id>.webp`), and
  `thumbTime` (optional, an animated scene only: the moment of its animation the
  thumbnail shows, in seconds from 0 to 600, as the timeline counts; without it the saved
  pose, so a skinned character shows its walk, not its rest pose). Categories, in display order: `product`,
  `interior`, `outdoor`, `characters`, `vehicles`, `education`, `abstract`. Thumbnail:
  **480 × 270 WebP** (16:9, quality 82, about 40 KB at most), drawn by core's
  `renderPicture` (Render image's look: the scene's render camera, else framed; the
  ground shadow; the scene's background, else white). Names and tags are translated with
  the model library's (`translations/<lang>.json`: a scene's name under `names` keyed by
  its id, its tags under `tags`; `tools/model-library/translate.mjs export|merge|check`
  covers them; the translators as for every text, i18n.md; zh-TW generated by
  `tools/zh-tw.mjs`).
- **(d) Objects and scenes.** A new low-poly object that the user should be able to
  adjust (sizes, counts) is a **recipe** in the gallery (`packages/scene3d-core/src/
recipe/gallery/<id>.json`, listed in `gallery.ts`, its name a `recipe…` key of the
  editor's dictionary). A fixed mesh comes only from the model library's CC0 sources
  (its import tool), never as a hand-made mesh file. Scenes are separate sample files
  that combine primitives, recipes, library models, lights, cameras and animation.
- **Licence (decided 2026-11-12, coordinator under the owner's standing instruction).**
  The samples are our own model-authored work, released CC0 under the model library's
  terms, as the music library's pieces are. Every model a sample embeds is CC0 itself
  (a rigged character included), and its source is in the entry's `sources`; the list's
  test refuses any other licence and a library id the catalogue lacks.
- **(e) Characters.** A scene keeps and plays skinned and morph-target models and their
  clips (`a model's skinned and morph clips play and are kept on save`); bones, weights
  and morph targets are not authored in the editor. So a sample with a rigged character
  embeds a CC0 rigged model (the model library, e.g. Kenney's characters) and uses its
  own clips; transforms, lights and cameras are keyed as usual.
- **(f) Headless render.** Nothing renders 3D in Node (the CLI reads and writes scenes
  only). The thumbnails and a contact sheet are drawn in headless Chromium as the model
  library's are: `node tools/model-library/import.mjs scene-thumbs [--only <id,…>]
[--force] [--port 4890] [--max-load 30]` writes the missing 480 × 270 WebPs (an entry
  with `thumbTime` posed there first, by core's `Player`: the scene clip and the models'
  playing clips), and
  `node tools/model-library/import.mjs scene-sheet <out.webp>` writes all thumbnails in
  one grid with their ids (both waiting while the 1-minute load is over 30).
- **(g) Limits and hosting.** A sample GLB is at most 3,000,000 bytes (it may embed
  library models, which are at most 2,000,000 each), at most 300,000 triangles, textures
  at most 1024 px, no Draco, meshopt or Basis (no decoder needed). The files travel in
  the `models` pack (required, as the model library's) and are served
  beside them under the template files' `models/` folder (`models/scenes/`,
  `models/scene-thumbs/`; the template site's file limit counts them).
- **The list in the editor** (built in step 2, lazily as the library browser): File ›
  New from template… in a 3D tab opens a new 3D tab with the scene list (the library
  browser's look: thumbnails, names in the interface language, search, the categories);
  a chosen scene's GLB is fetched from its served path and opens there as a new,
  untitled scene named after it (first save asks where, as a template does). Without the
  files the list says it is not available, as the library browser does. The shell opens
  that tab with the template `scenes` (`EditorContext.template`); its new link is
  `#/new/3d?scenes`. The editor lifts the shell's loading screen (`onOpeningProgress`),
  shows the list over its container and opens the chosen scene, or an empty scene when the
  list is closed; the list's module and `scenes.json` load only then.
- **Home's 3D card (decided 2026-11-12, coordinator under the owner's standing
  instruction)** shows the scene count as Presentation's, Website & App's and Video's show
  their template counts (the same link, `templateCount`, counted while Home is idle), once
  the list has a scene; the link opens the scene list as File › New from template… does.

Acceptance (step 2): `every sample scene entry is CC0 with a well formed file, thumbnail
and category` (`packages/model-library/tests/`), `File New from template opens the scene
list in a new 3D tab` (`apps/web/tests/`), `a chosen sample opens as an untitled scene`
(`apps/scene3d/tests/`), `the scene list stays out of the editor's first open`, and `Home's 3D card counts the sample
scenes` (`apps/web/tests/`).

## AI and outside agents

**Owner-delegated decision, 2026-11-12: the 3D editor integrates with AI like every
editor.** Besides writing parametric and CSG objects as recipes, the in-app agent reads
the scene (objects, materials, lights, cameras, animation) and changes it only through
the document's undoable operations: it adds and transforms objects, sets materials and
lights, inserts models of the model library, sets keyframes and clip settings, and
renders a picture. Outside agents get the same through the CLI and MCP tools
`model3d_read` and `model3d_apply` (with `model3d_check` and `model3d_create`) and
`guide("3d", …)`, following the `*_read` / `*_apply` / `guide` conventions of the other
kinds. Every AI control is hidden until a provider is configured, and the agent's code
(catalog, guide, surface) loads only when the agent is first used: it is never in the
editor's first open. The user's standing instructions for the 3D editor
(AI settings › Instructions, row "3D", kind `scene3d`; [ai.md](ai.md), Instructions) go
into the system prompt of each Send of its dock, as for every editor (test
`the 3D editor keeps its own instructions, listed in the settings dialog and sent by its
dock`).

The animation operations have their own guide group (`guide("3d", "animation")`), and so
do the modelling operations `mesh` and `boolean` (`guide("3d", "modelling")`); a
library model is an `add` of `{ kind: 'model', library: '<catalogue id>' }` found with
`model3d_library_search { query, category?, limit? }` (in the app the file comes from our
own host; in the CLI from the fetched library files, else the tool says the library is
not installed: `packages/model-library/files/` of the checkout the CLI runs in, found
from the package root whether it runs from `src/` or bundled in `dist/`, test `the CLI
finds the model library from its sources and from its bundle`); and, in the app only, `model3d_render { width?, height?, format?,
transparent? }` renders the picture and opens it as a new background tab (`openNew`),
like other AI outputs.

Every AI control is hidden until a provider is configured ([ai.md](ai.md)). The in-app
AI, the command line and the MCP server share one catalog, one guide and one way to read,
edit and check a scene, as Music and Design do ([agent-editors.md](agent-editors.md),
Shared catalogs; [music/cli-and-acceptance.md](music/cli-and-acceptance.md), Command line and MCP).

### The shared part (`./agent`)

`packages/scene3d-core/src/agent/` (subpath `./agent`) is DOM-free and runs in Node:

- **Catalog:** `sceneOpCatalogBody()` (domain `3d`, the `GuideDomain` of
  `@gladoffice/platform/op-catalog`) has every operation of `SceneDoc.apply` in three groups:
  `ops` (the ten scene operations in their table order), `animation` (`key`, `unkey`,
  `retime`, `clip`, `clipRemove`, `duration`; Phase 2: animation) and `modelling` (`mesh`,
  `boolean`; Phase 2: modelling). Each entry's signature is the operation's usage
  line that `SceneOpError` names (`OP_USAGE` of `./doc`, one source), its note says what
  it does, and its fields are a JSON schema (`sceneOpSchema(op)`) for the guide and the
  field check below. The MCP tools' `ops` name no operation (`{op: string}`); the guide lists them.
- **`readScene(doc, { node?, keys?, limit? })`:** the scene for a model, as compact JSON:
  `{ scene, extent?, nodes, triangles, tree, more?, note?, animation? }`. `scene` is `SceneSettings`;
  `extent` is `{ size, min }`, the world bounds of every model, primitive and recipe read
  (width, height and depth, and the lowest corner, metres; left out when there is none); `nodes`
  and `triangles` count the scene (or the node read); `tree` is `describe()` with numbers
  rounded to 3 decimals and defaults left out: `position` and `rotation` at `[0, 0, 0]`,
  `scale` at `[1, 1, 1]`, `hidden: true` only for a hidden node, `children` only when not
  empty, a material without its off values (no emission, opaque, one-sided, no picture,
  metalness 0), a light without the fields its type does not use (and `castShadow` only
  when on). A model, primitive or recipe also has `size` and `min`, its own world bounds
  the same way, and a model `materials`, each slot's `color`, `metalness` (when not 0) and
  `roughness` (an evaluation model, asked how big a model was, said the scene gave no
  dimensions; test `model3d_read gives each object's size and bottom corner and the
scene's extent`). `gladoffice model3d read` prints them as `size 2x1x1 m from 0,0,-2.5`
  on each node's line and `extent …` in its summary line. `node` reads one node and its children (an unknown id throws `no node "…"`).
  Past `limit` nodes (default 200, depth first) the rest are counted in `more` with a
  `note` that says to read one group with `node`. `animation` is left out for a scene
  without animation (no track, no model clip, the default 5 s at 30 fps); otherwise it is
  `{ duration, fps, name?, clips?, tracks? }`: `name` only when the scene clip is not
  "Scene", `clips` the model clips without their settings at the defaults (`start` 0, `end`
  the clip's length, looped, speed 1), `tracks` each track's `{ id, property, keys, from,
to }` with `keys` the key count and `from` and `to` its first and last time. With `node`
  only that subtree's tracks and models' clips are listed; `keys: id` gives that node's
  tracks with every key (`{ time, value, ease }`, rounded) in place of the count (an unknown
  id throws `no node "…"`).
- **`applyOps(doc, ops, { recipes?, readModel?, library?, label? })`:** one `doc.apply`,
  so one undo step. Before the document sees the batch, each operation's name and fields
  are checked against the catalog: an unknown operation is `unknown_op` with `supported`
  and a `did_you_mean`; an unknown field (also inside `add`'s `node`) is `op_rejected` with
  a `did_you_mean` and the usage. Three conveniences resolve first: a `recipe` node whose
  `recipe` is a string is the gallery recipe of that id (`target_not_found` with the
  `available` ids otherwise); a `model` node with `library` (an id of the model library,
  in place of `asset`) is read with `doc.addAsset` from `library.bytes(id)`
  (`target_not_found` when the library has no such model; without a `library`, refused
  with "the model library is not installed"); and with `readModel` (the command line
  only) a `model` node whose `asset` is a `.glb`, `.gltf`, `.obj` or `.stl` path is read
  with `doc.addAsset`. A `SceneOpError` becomes the CLI failure `{ index, op, code, message, usage }`
  (`target_not_found` with the ids there are and a `did_you_mean` for a missing node).
  The result is `{ applied: true, ops, created, removed }` (node ids, by diffing the
  tree) or `{ applied: false, failure }` in the shape of every other `*_apply`
  (`OpFailure`); a rejected batch changes nothing.
- **`checkScene(doc)`:** findings `{ code, level, message, id?, ids? }`, kept small:
  `below_ground` (warning: a visible primitive, recipe or model whose world bounds go
  more than 1 cm below y = 0), `floating` (warning: a visible primitive, recipe or model
  whose world bottom is more than 1 cm above the ground and above every object under it,
  with no object whose bounds reach its bottom within 1 cm; the message says the gap and
  the height of what is under it: a model placed primitives by their centres; test
  `model3d_check finds an object floating with nothing under it`), `overlap` (warning: visible objects of the same kind,
  shape or recipe, parameters and world transform to the millimetre: stacked copies),
  `no_light` (warning: an image is lit by the neutral rig), `no_camera` (info: an
  image is rendered from the current view), `triangles` (warning past 1,000,000, a
  fifth of the document's limit: the editor gets slow). `SCENE_CHECKS` lists the codes.
- **Model library:** `ModelLibrary` is `{ search(query, { category?, limit? }), bytes(id) }`
  (`src/agent/library.ts`); a search answers `ModelLibraryHit`s `{ id, name, category,
size, triangles }`. The core never reaches the library itself: the editor passes a
  library that reads `packages/model-library`'s catalogue and fetches the GLB from our own
  host; the CLI one that reads the catalogue and the package's fetched `files/models/`.
  `librarySearch(library, input)` is the search tool's answer for both (`{ results, note
}`, at most 20 unless `limit` says otherwise, at most 100).
- **Guide:** topics `ops` (an intro on units, ids and batches, the `ops` group's usage
  lines, then each operation's note, fields and examples), `animation` (an intro on the
  scene clip, tracks, keys, eases and model clips, then the `animation` group as `ops`
  shows its group), `modelling` (an intro on mesh edits, parts and selections, every mesh
  tool's usage line from `MESH_USAGE` of `src/mesh/usage.ts`, which holds no code, then the
  `modelling` group), `recipe` (the authoring guide,
  `recipeGuide()` of `./recipe`, with how to add and adjust one) and `gallery` (each
  built-in recipe's id, name and parameters with their ranges, and how to add one by
  id). `recipe` and `gallery` import `./recipe` on use; every function that needs it
  takes a `RecipeLoader` (`{ recipeGuide, galleryList, loadGalleryRecipe }`), so tests
  and the CLI's tests inject a stand-in. `sceneGuide(topic, recipes?)` answers a topic or
  a refusal that lists the topics with a did-you-mean.
- **In-app surface:** `createSceneAgentSurface(doc, hooks)` returns the
  `HostedAgentSurface` the shell's agent host needs (`createAgentSurface` of
  `@gladoffice/platform/agent-surface`, domain `scene3d`); the editor only passes it from
  `mountEditor` as `EditorHandle.agent` when the mount has an `agentSessionId`, and
  disposes it with the editor. The editor's `agent` (`apps/scene3d/src/agent.ts`) answers
  the dock's calls by loading `./agent` with `import()` on the first one and creating the
  surface then, so neither is in the editor's first open; the shell needs nothing more
  (the dock is generic; `AgentDomain` and Auto thinking already list `scene3d`). The
  editor's hooks: its selection, `editable` until it is disposed, the summary lines from
  its dictionary (`aiAdded`, `aiRemoved`, `aiChanged`), `./recipe` loaded on use, the
  model library (`ownLibrary`: `@gladoffice/model-library`'s catalogue and search, each
  GLB fetched from our own host by `modelUrl`) and, where the shell opens tabs, the render
  tool (`renderPicture` of `./render`, loaded on use, on the Render image dialog's
  source; the picture opens with `openNew(file, { background: true })`).
  Acceptance (`apps/scene3d/tests/agent.test.ts`): `the agent surface is created only for
a mount with an agent session and never imported statically`, `an agent apply is one
undo step the user can undo`, `searches the model library and renders a picture into a
new background tab`. Hooks: `selection()` (the selected ids), `editable()`,
  `summary(result)` (a step's line in the interface language; English by default: "Added
  2 object(s)", "Removed 1 object(s)", else "Changed the scene"), `recipes`, `library`
  (a `ModelLibrary`) and `render(request)` (the editor renders with `renderPicture` and
  opens the picture with `openNew`, and resolves to a line for the model). Tools
  (`sceneTools()`): `model3d_read {node?, keys?}`, `model3d_apply {ops}` (each call one
  undo step; the result adds the checker's count), `model3d_library_search {query,
category?, limit?}` (only with `library`), `model3d_render {width?, height?, format?,
transparent?}` (only with `render`; 1920 × 1080 PNG by default, 16 to 8192 pixels, no
  transparent JPEG), `model3d_check {}` and `guide {topic}`. The
  opening context is `readScene` with 60 nodes and the selected ids. A batch that removes
  8 nodes or more, or every node, is confirmed first (`delete-content`, unit
  `elements`). Run undo undoes the run's steps while no other change came between or
  after them, also while a library model loaded, else answers `not-latest`, as Music does
  (`Undo run keeps what the person added while a library model loaded`, `a batch the person
overtook while its model loaded builds nothing`, `Stop ends the download of a library model, and
the next run starts`). The prompt
  (`SCENE_SYSTEM_PROMPT`) says: read first, the guide before the first operation, an
  object the user asks for ("a bookshelf, five shelves") is one `add` of a recipe node
  (a gallery id with the values asked, or a recipe written from the recipe guide) whose
  sliders the user then adjusts, a library model for a real-world object the user names
  when the search tool is there, objects on the ground and apart, a primitive's position
  is the bottom centre of its shape (a sphere of radius r at y = h touches y = h; stack
  the next one at the top of the one below; the guide's `ops` intro says the same), the
  front faces +Z (the front view looks from +Z; faces and fronts go on +Z), saving and
  exporting through the workspace tools (`SAVE_THROUGH_WORKSPACE`; test `the prompt and
the guide say where a primitive stands and which way the front faces`), a light and a camera
  for an image, the render tool when the user asks for an image, and to animate: the
  animation guide first, then a key at the start and the end of each motion. Auto thinking is on for `scene3d` ([ai.md](ai.md), Thinking: recipes
  are expressions and geometry).
- **Loading:** nothing in `./agent` is imported statically by the other parts of core or
  by the editor (`import type` aside): the editor imports it when the agent is first
  used (`the agent stays out of the document, the view and the editor's first open`).

### Command line and MCP

`packages/cli` gets a `model3d` command and one MCP tool per verb, on `.glb` files through
`./doc` and `./agent` in the CLI process. Nothing is rendered in Node. The guide domain is
`3d` (`GuideDomain` takes it as it is; the read hint of an op error names the `model3d`
command).

| MCP tool                 | Command                                                                         | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `model3d_read`           | `model3d read <file> [--node id] [--keys id] [--limit n]`                       | A summary line (nodes, triangles, background, ambient, render camera), an outline of the tree and the animation (a line per track, or `--keys` one node's keys); `--json` (and MCP) carry `readScene` as `detail`. Reads `glb`, `gltf`, `obj` and `stl`                                                                                                                                                                                                                                                      |
| `model3d_apply`          | `model3d apply <file> --ops <file\|-> [--dry-run] [--out <file.glb>] [--force]` | Opens the file, runs `applyOps` (a model may be a file path or a library id), saves GLB in place or to `--out` (a file that is not GLB needs a `.glb` `--out`). A rejected op answers the shared envelope (`op N (name) rejected: …`, `detail.failures`, `detail.batch`, `code`, `suggestion`) and writes nothing; `detail` has `created`, `removed`, `check` (counts and the first five findings) and, when a save leaves something out, `not_kept`; such a file is never written over (Saving and opening) |
| `model3d_check`          | `model3d check <file>`                                                          | `checkScene` as the shared check envelope (`issues[]` with `code`, `level`, `path` "node n3", `ids`, `message`; `counts`; `checks`); a file that does not open is one `parse` error                                                                                                                                                                                                                                                                                                                          |
| `model3d_create`         | `model3d create --out <file.glb> [--ops <file\|->] [--force]`                   | A new scene, empty or with a first batch (a rejected op writes nothing)                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `model3d_library_search` | `model3d search <query> [--category c] [--limit n]`                             | Models of the library (`librarySearch`) as `detail.results`, a line each in the human form; "the model library is not installed" (`unavailable`, `detail.needs: "library:models"`) when `packages/model-library/files/models/` is missing, as in the npm package                                                                                                                                                                                                                                             |
| `guide`                  | `guide 3d [ops\|animation\|modelling\|recipe\|gallery\|<op>]`                   | The topics; `ops`, `animation` and `modelling` their group's operations; `recipe` and `gallery` from `./recipe`; one operation with its JSON schema (`--json`)                                                                                                                                                                                                                                                                                                                                               |

- `model3d_apply` and `model3d_create` advertise `ops` without the op names
  (`model3d-ops`; `guide 3d` lists them, agent-editors.md, Guides and the token budget); `GuideDomain` lists `3d`; the resource `gladoffice://guide/3d` is
  `guide 3d ops`. The server's instructions name the loop: `model3d_read →
guide("3d", "ops") → model3d_apply → model3d_check`, a new scene is `model3d_create`,
  an asked-for object is a recipe node (`guide("3d", "gallery")`, `guide("3d",
"recipe")`), animation is `guide("3d", "animation")`.
- `model3d_read`, `model3d_apply`, `model3d_check` and `model3d_library_search` share
  their names (and `ops` schema) with the in-app tools; `model3d_create` is MCP-only (it
  writes a new file) and `model3d_render` in-app only (it draws with the browser's WebGL)
  (`agent-catalog-parity.test.ts`).
- **The library in the CLI:** `packages/cli/src/formats/scene.ts` exports `cliLibrary()`
  (the catalogue and search of `packages/model-library`, imported on use, and the GLB
  from its `files/models/`) and `sceneLibrary` (`dir`), which the CLI's tests point at a
  folder with one stand-in file for a real catalogue id.
- **Recipes in the CLI:** recipe nodes build with `./recipe`'s `buildRecipe`, the core's
  default, imported on use. `packages/cli/src/formats/scene.ts` exports `sceneRecipes`
  (`build`, `source`), which the CLI's tests set to stand-ins
  (`packages/cli/tests/scene-helpers.ts`). The core's agent tests run the guides and a
  gallery recipe both against injected stand-ins and against the real `./recipe`.
- **Packaging:** the npm bundle bundles `scene3d-core` and three.js (MIT, in
  `THIRD-PARTY-LICENSES.txt`) into chunks loaded only by the `model3d` command and its
  guide, as `music-core` is; three.js is no runtime dependency of the `gladoffice`
  package, and `tests/startup.test.ts` counts `scene3d-core` and three.js as engine
  inputs that the entry chunk must not hold.
- **Later:** realistic or organic models through a 3D generation provider the user
  configures (TODO.md).

Acceptance (`packages/scene3d-core/tests/agent.test.ts`):

- `the scene guide lists every operation of the catalog`
- `the recipe and gallery guides come from ./recipe` (with a stand-in, and again with the
  real `./recipe`)
- `model3d_read lists ids, kinds, transforms and parameters compactly`
- `model3d_read summarises a scene past the node limit with a note`
- `model3d_read reports the animation compactly and one node's keys in full`
- `model3d_apply rejects a bad batch naming its index, reason and usage and changes nothing`
- `model3d_apply names an unknown op or field with a did-you-mean`
- `model3d_apply is one undo step and returns the ids it created`
- `model3d_apply adds a gallery recipe by its id` (with a stand-in, and again with the
  real `./recipe`)
- `model3d_check finds objects below the ground, stacked duplicates, no light, no camera and a heavy scene`
- `the scene agent surface reads, applies one undo step per call and undoes a run while it is the latest`
- `removing many nodes asks the user first`
- `model3d_apply adds a library model by its id`
- `model3d_library_search lists library models, and says when the library is not installed`
- `model3d_render renders through the editor's hook and is absent without it`
- `the agent stays out of the document, the view and the editor's first open`

(`packages/cli/tests/model3d.test.ts`):

- `model3d_create writes a GLB that model3d_read reads back`
- `model3d apply writes the batch and rejects a bad op with its index, reason and usage, writing nothing`
- `model3d apply refuses a scene of a newer format and writes nothing`
- `model3d apply on a file that is not GLB needs a .glb --out and leaves the file as it was`
- `model3d check lists the findings in the shared check envelope`
- `model3d search finds library models and apply adds one; without the files the library is not installed`
- `guide 3d lists the topics and prints ops, recipe and gallery`
- `mcp scene tools: create, read, apply, check and guide over the protocol`
  (`packages/cli/tests/mcp-workflows-model3d.test.ts`, with the library search), and the
  3D tools in
  `the MCP server lists the same tools as the in-app catalog`
  (`agent-catalog-parity.test.ts`) and `every registered tool is called through the
server by a test` (`mcp-coverage.test.ts`)

## Budgets

`tools/check-web-build.mjs`:

- nothing of `apps/scene3d`, `packages/scene3d-core`, `packages/model-library`,
  three.js, `three-bvh-csg` or `three-mesh-bvh` is in the initial shell or in another
  kind's first open (the 3D viewer shares `./io` and `./view` with the editor and nothing
  else);
- the 3D viewer's first open stays within its 250 KiB Brotli;
- the 3D editor's first open: at most 12 requests, and its own code (the editor, core and
  three.js) at most 200 KiB Brotli. First measured 2026-11-12 (beta after next's sync 2):
  12 files, 227.6 KiB Brotli in all, own code 189.8 KiB. three.js with the loaders, the
  orbit controls, core's opening `./io` and `./view` modules and core's scene document
  (`./doc`'s `doc`, `file`, `material`, `nodes` and `primitives`, with `./anim`'s
  `model`, `tracks` and `types`) are one chunk (`three`, `apps/web/config/scene3d-chunks.ts`):
  the document is also what the 3D clip of Design, Slides and Video opens with, after
  three.js, and on its own it would be one more file in the editor's first open. The 3D
  viewer loads `three` on use, not in its first open. The icons are the editor's own copies
  (`ownLucideIcons`). The 12: the 5 files every editor opens with, the editor's chunk and
  stylesheet, `three`, the dictionary (shared with the model library picker, which Design
  and Slides load on use) and the `fonts` chunk with its stylesheet, which Docs and Sheets
  open with (11 files, measured first). The colour fields (`ColorField.svelte`) use
  `@gladoffice/ui`'s `ColorDropdown`, `ColorPicker`, `menu.ts`, `color-palette.ts` and
  `color-picker.css`, which Sheets opens with too; left to Rollup, the 3D editor's import
  cut them into three files of their own in Sheets' first open (2026-11-12, after sync 5:
  Sheets 36 against next's 32). So they are pinned (`scene3dChunk`, `uiColourGroup`) into
  one `fonts` chunk with the modules `next` puts in `fonts` for Docs and Sheets
  (`pasted-html`, `wheel-zoom`, `ai-panel-prefs` and its store, `shell-language`, their
  stylesheets, `dropdown.css`, `ribbon-collapse.css` and `@gladoffice/ui`'s `fonts/office.css` (Docs' `fonts.css` until next's font move, 2026-11-12); no React, no
  shapes since next moved those out): Sheets and Docs keep next's file count, Docs takes
  the colour dropdown's few KB, the 3D editor loads `fonts` (it imports only Svelte's
  chunk). A module added to that list enters all three first opens
  (`apps/web/tests/scene3d-chunks.test.ts`: `the colour dropdown and palette are one chunk
with Docs' and Sheets' shared ui modules`). That pin made Rollup cut ui's `popover-dismiss.ts`
  (which the dropdown imports) and Svelte's version stamp out of the `plain-click` chunk every
  first open and the shell load, a file more for each; so `plain-click` is pinned too, as next
  has it (`plainClickGroup`; `the links chunk keeps the popover dismiss and Svelte's version
stamp with it`);
- out of the editor's first open: the CSG modules, the OBJ and STL writers, the decoders,
  the library browser and catalogue, the render dialog, the gallery recipes, `renderFrames`,
  the Video viewer's muxers and GIF writer, and
  `apps/scene3d/src/{timeline,video,library,editmode,render}` with core's `./anim` entry
  and `Player`, `./agent`, `./mesh` and `./render` (the document's own animation model
  loads with it); none of the editor's parts of core (`doc`, `recipe`, `render`, `anim`,
  `agent`, `mesh`) is in the 3D viewer's first open (`tools/tests/check-web-build-lazy.test.mjs`:
  `the 3D editor's timeline, video, library, edit mode, render, player, agent, mesh and CSG
stay out of its first open`).
- The root `test:all` and `typecheck:all` run `@gladoffice/scene3d`, `@gladoffice/scene3d-core`
  and `@gladoffice/model-library`, and `test:web:unit` the packer's
  `tools/model-library/tests/glb.test.mjs`. `tools/i18n-untranslated.mjs` lists the editor's
  dictionary (a language without a file counts every string as untranslated; `--apply`
  starts the file from English) and the 3D viewer's.
- the decoders (`src/io/decoders.ts`, three's `DRACOLoader`, `KTX2Loader` and their
  helpers, `meshopt_decoder.module.js`, and the emitted `draco_*` and `basis_transcoder*`
  files) are in no first open and not in the initial shell, for the 3D viewer and the 3D
  editor alike (`tools/tests/check-web-build-lazy.test.mjs`: `the glTF decoders stay out of
every first open and the shell`).

## Phase 2: animation (`./anim`)

Animation is glTF animation: what the editor plays and writes is what every other program
reads. The clips, tracks, keys and their operations live in the document (`./doc`,
`src/anim/{model,tracks,types}.ts`, loaded with it: they are small and saving needs them);
`packages/scene3d-core/src/anim/` is also the subpath `./anim` (DOM-free), which adds the
`Player`. The editor's timeline is `apps/scene3d/src/timeline/`, loaded when the timeline is
first opened.

- **Clips.** A document has clips (`AnimationClip`), each with a name and a duration. A
  clip a model file brings (skinned, morph-target or node animation) is kept as it is,
  listed under its model, and can be played, renamed, trimmed (start and end), looped,
  sped up or slowed down and removed, but its keys are not edited in phase 2. The scene has
  one clip of its own, the **scene clip** (id `scene`, name `Scene`, 5 s and 30 frames per
  second by default), which holds the keys the user sets; its length is the timeline's.
  A model's clips get the ids `c1`, `c2`, …; when a model is added only its first clip
  plays. Clip names are unique in a document (a clip that comes in with a taken name gets
  ` 2`, ` 3`, …). A clip whose tracks are under one model node is that model's
  (`ClipInfo.model`, and `SceneNode.clips` lists a model's clip ids); a clip of a file
  that animates several top-level nodes has no model (`null`). A duplicated model gets
  copies of its clips; a removed model's clips leave the list and come back with undo.
- **Tracks and keys.** A track is one property of one node of the scene clip. The
  properties (`doc.keyable(id)` lists a node's): `position`, `rotation` (degrees, Euler
  XYZ, as in `transform`; played as a quaternion), `scale` (each `[x, y, z]`), `visible`
  (true or false); on a primitive its material's `color` (`#rrggbb`), `opacity` (0 to 1)
  and `emissiveIntensity`; on a light its `color` and `intensity`; on a perspective camera
  `fov` (1 to 179); on a model `morph:<target name>` (the weight of that morph target in
  every part of the model that has it). A model's own materials are not keyed in phase 2.
  A key is a time (seconds, 0 to the scene clip's duration; two keys closer than 0.1 ms
  are the same key), a value and an ease to the next key: `linear` (the default; rotations
  slerp), `step` or `smooth` (a cubic with automatic tangents, as glTF `CUBICSPLINE`
  evaluates it: the slope through the neighbouring keys, flat at the first and last key).
  `visible` keys are always `step`.
- **Operations** (through `SceneDoc.apply`, undoable like every edit; a bad one rejects
  the batch with its usage, like every operation):

  | Operation    | Fields                                                           | Does                                                                                                                 |
  | ------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | `key`        | `id`, `property`, `time`, `value?`, `ease?`                      | sets a key (the present value when none is given; a key at that time keeps its ease)                                 |
  | `unkey`      | `id`, `property`, `time`                                         | removes a key; the last key removes the track                                                                        |
  | `retime`     | `id`, `property`, `from`, `to`                                   | moves a key in time (replacing a key at `to`)                                                                        |
  | `clip`       | `clip`, `name?`, `start?`, `end?`, `loop?`, `speed?`, `playing?` | changes a model clip's settings (trim in the clip's own seconds; speed 0.05 to 20); the scene clip takes only `name` |
  | `clipRemove` | `clip`                                                           | removes a model clip (not the scene clip)                                                                            |
  | `duration`   | `seconds?`, `fps?`                                               | the scene clip's length (1 to 600 s) and the timeline's frame rate (24, 25, 30, 60)                                  |

  Keys past a shortened duration are kept and not played.

- **Reading.** `doc.describeAnimation()` gives plain JSON for the timeline, the AI and
  the CLI: `{ duration, fps, clips: ClipInfo[], tracks: AnimTrack[] }`, the scene clip
  first in `clips` (`ClipInfo` is `{ id, name, scene, model, duration, start, end, loop,
speed, playing }`), `tracks` the scene clip's (`{ id, property, keys: { time, value,
ease }[] }`, keys in time order). The change event of an edit that touched animation has
  `animation: true`.
- **Playing.** `new Player(doc)` (`./anim`): one `AnimationMixer` on the document root;
  the scene clip and the playing model clips play together (a model clip from its start,
  at its speed, looped or held at its end). `seek(time)` poses the scene exactly
  (deterministic and independent of what was played before, for rendering frames: frame
  `n` is `seek(n / fps)`); `play()`, `pause()`, `update(dt)` (advances while playing; at
  the end it loops when `loop` is true, the default, or stops), `time`, `duration`,
  `isPlaying`, `onTick(listener)` (after every pose, with the time; returns the
  unsubscribe), `dispose()`. The core never waits on the browser: the caller drives
  `update`; `animationFrames(player)` does it with `requestAnimationFrame` and returns the
  stop. The player rebuilds on the next pose after any document change. A pose stays on
  the nodes (the scene shows the playhead's frame; saving writes it as the nodes'
  transforms), as Blender keeps the current frame; `key` without a value keys that pose.
- **Auto key.** `apply(ops, label, { autoKey: time })`: an operation that changes a
  keyable property (`transform`'s position, rotation and scale; `visible`; a primitive's
  `material` colour, opacity and emissive strength; a light's colour and intensity and a
  camera's field of view through `set`) also sets a key of each such property at `time`,
  with the new value, in the same undo step. A track it starts after 0 s also gets a key
  at 0 s with the value from before the edit, so the first change already animates
  (test `auto key starting a track after 0 s also keys the old value at 0 s`). The
  timeline passes the playhead when Auto key is on.
- **Timeline** (a panel under the viewport, closed until opened): play, pause, loop, the
  playhead, a row per animated node with its tracks, keys as diamonds that drag in time,
  copy and paste of keys, the clip list of each model with play toggles, zoom of the time
  axis. Keys: Space plays and pauses, `K` sets a key on the selection's transform,
  `,` and `.` step a frame.
  - **Parts** (`apps/scene3d/src/timeline/`): `mountTimeline(options)` (`target`,
    `strings`, `lang`, `doc`, `selection`, `onTime?`, `onPose?`, `frames?`) returns
    `{ state, setStrings, dispose }`; `state` is a `TimelineState` (`model.svelte.ts`)
    that knows the editor only through `{ doc, selection(), onTime?, onPose?, frames? }`
    and owns the `Player`. Every pose (scrub, play, frame step, an animation change) calls
    `onTime(time)` and `onPose()`, so the editor redraws its view. The strings are `strings.en.ts` (keys `tl…` and
    `prop_…`), merged into the editor's dictionary.
  - **Transport:** previous frame, play and pause, next frame, loop, the time as seconds
    and frame, the length (1 to 600 s) and frames per second (24, 25, 30, 60), Auto key,
    Set key, zoom out and in.
  - **Rows:** a row per node that has keys or model clips, in outliner order and named as
    in `describe()`; its summary diamonds stand for all its keys at a time. The row opens
    into its tracks (property names through string keys; `morph:` tracks as Shape: name).
    A model's clips follow its row; clips of no model come under Other clips. Over 200
    rows only the rows in view are drawn.
  - **Keys:** a click selects, Shift+click adds or removes, a drag moves the selected keys
    and lands each on the frame grid of the document's fps as one `retime` batch (one undo
    step) on release; the context menu (or the Menu key, Shift+F10) sets the ease
    (linear, step, smooth; `visible` stays step), copies, pastes and deletes. Paste puts
    the first copied key at the playhead and leaves out keys past the end. Delete and
    Backspace remove the selected keys; Ctrl/⌘+C and Ctrl/⌘+V copy and paste; Escape clears
    the selection. Rows and keys are focusable: Left and Right move between keys of a row,
    Up and Down to the nearest key of the row above or below, Enter selects.
  - **Clips:** a play toggle, loop, speed (0.05 to 20) and a bar in the clip's own seconds
    at its speed with trim handles for start and end (a drag is one undo step on release;
    Left and Right move a handle by one frame).
  - **Ruler:** a click or drag scrubs the playhead on the frame grid (and pauses); Left,
    Right, Home and End by keyboard; a tick per frame once frames are 6 px apart. Ctrl or ⌘
    with the wheel zooms about the pointer (10 to 2,000 px a second), the buttons by 1.5.
    Changing the fps changes only the grid: keys keep their times.
  - **Auto key** is the timeline's switch; the editor passes `state.applyOptions()`
    (`{ autoKey: time }` while it is on, else `{}`) to its own `apply` calls.
  - **In the editor** (`apps/scene3d/src/TimelinePanel.svelte`): the toolbar's Timeline
    toggle (lucide `film`, `aria-pressed`) shows the panel under the viewport, 220 px high
    at first; a handle on its top edge (a `separator`, also by Up and Down) resizes it
    between 120 px and 60 % of the editor, and the height is kept for the session
    (`sessionStorage`). The first open loads `./timeline` with `import()` and mounts it
    with `{ target, strings, lang, doc, selection, onPose }`; closing hides it and keeps
    it; the editor's language switch calls `setStrings` and its `dispose` disposes it.
    While it is open the editor hands Space, `K`, `,` and `.` to it, and every edit of the
    editor (property fields, slider and gizmo drags, nudges) passes `applyOptions()`, so
    with Auto key on a drag stays one undo step with its keys. A pose redraws the view at
    once and the panels 100 ms later. The timeline's strings live in the editor's
    dictionary (`locales/en.ts`, one source); `timeline/strings.en.ts` picks its keys.
    Acceptance (`apps/scene3d/tests/timeline-editor.test.ts`): `the timeline opens from
the toolbar and stays out of the first open`, `an edit with auto key on sets a key in
the same undo step`.
- **Saving.** Clips are written by `GLTFExporter` (`animations`): the models' clips as
  they are (tracks bound to their objects), then the scene clip as a glTF animation with
  the standard channels glTF has: translation, rotation, scale and morph weights. A track
  whose keys share one ease is written with it (`LINEAR`, `STEP`, `CUBICSPLINE` with the
  automatic tangents); a track that mixes eases, and smooth morph weights, are sampled 30
  times a second and written `LINEAR`, so every program plays the same motion.
  `visible`, material, light and camera tracks have no glTF channel: they live only in our
  extras (`KHR_animation_pointer` can carry them later). The scene's
  `extras.gladoffice` gets `sceneClip` (the scene clip's name), `duration`, `fps`,
  `tracks` (the scene clip's tracks with their exact keys and eases) and `clips` (each
  written model clip's `{ name, start, end, loop, speed, playing }`, in file order); a
  document without animation writes none of them. Opening takes the scene clip from
  `tracks` (the glTF animation named `sceneClip` is then skipped, it is only for other
  programs) and every other animation as a model clip with its settings. A clip the file
  gives no `playing` for plays only when it is the first of its model in the file, as when
  a model is added: a plain GLB with several clips on one skeleton opens playing its first
  clip, the others kept and selectable, never all blended together; a file the 3D editor
  saved keeps its saved choice. A video's 3D clip opens its GLB the same way. `./io`'s
  `loadModel` returns the file's `animations`.

Acceptance (`packages/scene3d-core/tests/anim*.test.ts`): `a key at the playhead is one
undo step and reads back at that time`, `seek poses position, rotation, scale and
visibility between keys by their interpolation`, `removing the last key removes the
track`, `a model's skinned and morph clips play and are kept on save`, `the scene clip
saves as a glTF animation and opens with the same keys`, `auto key adds the key in the
edit's undo step`, `a plain GLB with two clips on one skeleton opens playing only the first`. Editor (`apps/scene3d/tests/timeline*.test.ts`): `the timeline lists
animated nodes and drags a key in time`, `space plays and pauses`, `the timeline stays
out of the editor's first open`.

## Phase 2: video export

Frames come from `renderPicture`'s renderer kept open (`./render`, `renderFrames`), each
at `Player.seek(n / fps)`; they are encoded with WebCodecs and written by the muxers the
Video viewer already has ([viewers.md](viewers.md), Video: WebM and MP4 as the browser
encodes them; GIF for short clips). Nothing new is downloaded. The dialog: size presets
as for a picture, frame rate, range (whole clip or a part), format; progress with Cancel;
the file goes through the shell's export. A browser without WebCodecs gets the formats
it can write, or a notice that it cannot.

In the editor: the toolbar's **Export video** (lucide `clapperboard`) is disabled, with a
screen tip saying so, while the scene has no keys and no model clips. It pauses the
timeline and passes its `Player`, or (the timeline never opened) a `Player` of its own
from `./anim`, loaded on use and disposed when the dialog closes; the source is Render
picture's; `fps` is the document's. The dialog's strings live in the editor's dictionary
(`video/strings.en.ts` picks the `video…` keys). Acceptance
(`apps/scene3d/tests/timeline-editor.test.ts`): `export video is offered once the scene is
animated and opens its dialog`.

- **Frames** (`./render`): a picture and a frame sequence share one stage
  (`src/render/stage.ts`: the off-screen `WebGLRenderer` set up once, and a draw that sets
  and restores what the render changes). `renderFrames(source, player, { width, height,
fps, range?, samples?, ground?, signal?, onProgress? })` is an async iterator of `{ frame,
index, time, timestamp, duration }` (timestamps and durations in microseconds from the
  first frame): for each frame `player.seek(time)`, one draw and a `VideoFrame` of the
  canvas (an `ImageBitmap` where there is no `VideoFrame`) taken in the same task; the
  caller closes each frame. A scene without a camera is framed once, at the first frame.
  The renderer closes and the player goes back to its time however the loop ends;
  `signal` cancels between frames with an `AbortError`. The renderer-free part is pure:
  `frameSchedule(duration, fps, range?)` (frame `n` at exactly `n / fps`, from the frame
  nearest the start to the one before the frame nearest the end, at least one; a range
  past the clip is cut to it; a rate outside 1 to 120, an empty clip or a range that ends
  before it starts is a `RenderError` `range`) and `playFrames(renderer, player,
schedule, options)` over a `FrameRenderer` (`frame(timestamp, duration)`, `dispose()`).
- **Formats** (`apps/scene3d/src/video/plan.ts`): the Video viewer's probe
  (`@gladoffice/viewer-video/formats`: `browserEnv`, `videoFormats`) at the video's size,
  keeping only WebCodecs routes (MediaRecorder records in real time and cannot take
  rendered frames): WebM (VP9, VP8 or AV1), MP4 (H.264), and GIF for parts up to 15 s.
  Sides are even (an odd side grows by one pixel).
- **Writing** (`apps/scene3d/src/video/encode.ts`, loaded when Export is pressed): WebM and
  MP4 through Mediabunny's `VideoSampleSource` with the first codec of the container the
  browser encodes, about 0.1 bit a pixel (1 to 40 Mbit/s), from
  `@gladoffice/viewer-video/media`; GIF through the viewer's GIF writer
  (`@gladoffice/viewer-video/gif`: at most 15 frames a second and 480 px wide).
- **Dialog** (`apps/scene3d/src/video/`, loaded on use): `openVideoDialog({ target,
strings, source, player, fps?, onVideo(bytes, mimeType, extension), onClose })`. Size
  presets and custom size as for a picture (the Render image dialog's strings), frame
  rate 24, 25, 30 or 60 (default the document's), part (the whole animation or from–to
  seconds), format (only what the browser writes, probed again when the size or the length
  changes; a notice when there is none), shadow on the ground; Export shows a progress bar
  and "Exporting… n %", Cancel stops it and keeps the dialog open; a failure shows its
  reason. Its strings are `apps/scene3d/src/video/strings.en.ts` (`videoStrings`, plus the
  shared keys `VIDEO_SHARED_KEYS`).
- **Budgets:** the video dialog, `renderFrames` and the muxers and GIF writer are never in
  the editor's first open (`tools/check-web-build.mjs`, the 3D editor's lazy parts).

Acceptance: `frames are rendered at exact clip times`, `a cancelled export stops between
frames and closes the renderer`, `a bad frame rate or range is refused`
(`packages/scene3d-core/tests/render-frames.test.ts`, with a fake renderer); `export lists
only the formats this browser encodes` (`apps/scene3d/tests/video-formats.test.ts`, with a
faked `VideoEncoder.isConfigSupported`); `exports the chosen size, rate, part and format and
hands the bytes over`, `shows progress, and Cancel stops the export and keeps the dialog
open`, `a browser that writes no format gets a notice and no Export`
(`apps/scene3d/tests/video-dialog.test.ts`); E2E `a two-second animation exports as a WebM
with the asked size and length` (`e2e/web/scene3d-video.spec.ts`).

## Phase 2: modelling (`./mesh`)

An **edit mode** on one mesh node (a primitive, a recipe or a model part; entering it on
a primitive or a recipe turns it into a plain mesh after a notice, since its parameters
stop applying). Our own half-edge mesh, `packages/scene3d-core/src/mesh/` (subpath
`./mesh`, DOM-free, loaded when edit mode is first entered).

- **Mesh.** `EditMesh` is a list of polygons over shared vertices (`positions`, `faces`
  of `{ v, uv, m }`: vertex ids counter-clockwise from outside, two UV numbers per
  corner, a material index); a half-edge view (`topology`) is built from it when a tool
  needs one. A valid mesh (`validate`, run at the end of every tool) has finite
  positions, faces of three or more distinct vertices, every directed edge used once (so
  an edge has at most two faces and their normals agree), no vertex without a face and
  no face without area. Loose edges and vertices are not held.
- **From geometry** (`fromGeometry`): positions welded by distance 1e-5, degenerate
  triangles dropped, and the triangles grouped back into polygons: a flat closed fan of
  three or more triangles whose outer edges are creases or boundaries becomes one polygon
  without its centre (a cylinder's or a disc's cap), then two flat triangles forming a
  convex quad become a quad (a triangle with the next one first, then with the neighbour
  across the longest edge of both). Triangles join only within one material group and
  with matching UVs. Three.js boxes, planes, cylinders, cones, tori and spheres come back
  as their quads, caps and pole triangles. Windings are made to agree, and a face that
  would use an edge a third time gets its own copies of that edge's vertices.
- **To geometry** (`toGeometry`): each face's corners become their own vertices,
  polygons are ear-clipped (concave ones included), normals are flat, or angle-weighted
  smooth when the mesh's `smooth` is on, UVs go per corner, and each run of faces with
  one material is a group. The geometry keeps its polygons in a hidden (not enumerable,
  so never exported) `userData.gdMesh`, so reading it back gives the same mesh with the
  same numbers; tools round positions and UVs to 32-bit floats so that holds exactly.
- **Numbering** (what an edit's indices refer to): the vertices and faces of
  `fromGeometry(geometry)`. For a geometry a tool wrote, that is the mesh the tool
  returned: vertices keep their order (removed ones close up), new ones follow; faces
  keep their places, new ones follow (Delete and Dissolve close up the gaps). For any
  other geometry, vertices in order of first appearance in the position attribute after
  welding, and faces in order of their first triangle. Edges are vertex pairs.
- **Selection** (`select.ts`, plain data): `MeshSelection` is a `mode` (`vertex`,
  `edge` or `face`) with the elements of that mode (`verts`, `edges` or `faces`); the
  other modes' elements are derived (a vertex selection holds the edges and faces whose
  vertices are all selected).
  Vertex, edge and face modes (`1`, `2`, `3`; edit mode opens in face mode); click, Shift+click (`combineSelection`,
  keeping the order of picking), box select (`boxSelect`, on vertex positions the editor
  projects; NaN for a hidden vertex; in face mode a face with every vertex in the box);
  select all, none, linked; edge loop by Alt+click (straight through vertices with four
  edges, or along a boundary); `edgeRing`.
- **Tools**, each one operation on the mesh and one undo step; each is a pure function
  `tool(mesh, selection, params) → { mesh, selection }` (the new selection is what it
  made) and refuses with a `MeshEditError` rather than leave an invalid mesh:

  | Tool (`edit.tool`)                    | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
  | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Move, rotate, scale (`transform`)     | one matrix on the selected vertices: `matrix` (16 numbers, column-major), or `translate`, `rotate` (degrees, XYZ), `scale` about `pivot` (default their centre)                                                                                                                                                                                                                                                                                                                                                                                          |
  | Extrude (`extrude`)                   | faces: each edge-connected region (or each face, `individual`) along its mean normal by `distance`, with a side quad on each boundary edge; a loose sheet (every boundary edge open) keeps a reversed copy as its bottom, so a lone face becomes a closed box; a whole closed part moves along its vertex normals. Edges: boundary edges only (an inner edge would get a third face), offset by `offset` or by `distance` along their face's normal. Vertices: the boundary edges between them (a lone vertex would make a loose edge, which is refused) |
  | Inset (`inset`)                       | faces inward by `distance` along the surface, per region or `individual`; the inner faces stay selected and get UVs from the face they lie in                                                                                                                                                                                                                                                                                                                                                                                                            |
  | Bevel (`bevel`)                       | edges between two faces with `width` and 1 to 8 `segments` along a round profile; where two bevelled edges meet they share the profile, where three or more meet the corner is closed by one flat polygon (not rounded); an end where one bevelled edge meets a corner puts its profile into the end face. Vertices: one segment, each vertex cut off by one flat polygon. A width that would pass the next vertex is refused                                                                                                                            |
  | Loop cut (`loopCut`)                  | the ring of quads across the selected edge, 1 to 16 `cuts`; `slide` (−1 < s < 1) moves the cuts together by s times their spacing; a face that is not a quad at an open ring's end gets the new vertices in its edge                                                                                                                                                                                                                                                                                                                                     |
  | Merge (`merge`)                       | `at: 'center'` (into the lowest-numbered vertex, placed at their centre), `'last'` (the last vertex of the selection) or `'distance'` (each cluster within `distance`, default 0.0001 m, into its lowest vertex); faces left without area go, a face that now passes a vertex twice splits, and two faces on the same vertices facing each other both go                                                                                                                                                                                                 |
  | Delete (`delete`)                     | the faces that use a selected vertex, a selected edge, or the selected faces (`what` overrides the mode)                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
  | Dissolve (`dissolve`)                 | keeps the surface closed: selected faces join into one polygon per connected group; a selected edge between two faces goes and its faces join (an end left with two straight edges goes too); a selected vertex goes and its faces join (a vertex with two edges just leaves its faces). A group whose outline is not one simple loop is left as it is                                                                                                                                                                                                   |
  | Fill (`fill`)                         | a face in each closed loop of selected boundary edges (or of boundary edges between selected vertices)                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
  | Subdivide (`subdivide`)               | selected faces once (flat): a triangle into four, a quad or larger polygon into a quad per corner around its centre; neighbours get the edge midpoints                                                                                                                                                                                                                                                                                                                                                                                                   |
  | Flip (`flip`)                         | reverses the normals of the selected faces and of every face linked to them (a part's normals always agree)                                                                                                                                                                                                                                                                                                                                                                                                                                              |
  | Recalculate normals (`recalcNormals`) | turns each linked part (of the selection, or every part) that encloses a negative volume inside out                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
  | Shading (`shade`)                     | `smooth: true` or `false` for the whole mesh                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

- **Plain mesh nodes.** There is no node kind of its own for an edited mesh: a plain mesh
  is a `model` node, and its meshes are its **parts**, numbered depth first from 0 (the
  node itself when it is a mesh, then the meshes under it, never those of another node;
  `meshParts(object)` of `./doc`). A primitive is one part; a recipe becomes one mesh
  before it is edited: its parts are merged in the node's space, a material group per
  part (one material when they share it), and the node keeps its object, name, transform
  and id. The node's sizes or recipe parameters stop applying, which the editor says in a
  notice before edit mode opens. Skinned, morphing and instanced meshes are not edited.
- **Boolean** is an object-mode command between two mesh nodes (primitives, recipes or
  models), the operation `boolean` (`a`, `b`, `mode`: `union`, `subtract` (b from a) or
  `intersect`): both are taken into `a`'s space (every part, with its transform), joined
  by `./recipe`'s CSG module (`src/recipe/csg.ts`, `applyCsg`, imported only by the first
  boolean), read back as polygons when the edit mesh can hold the result, and `a`
  becomes a plain mesh node holding it with `a`'s first material; `b` is removed. One undo
  step; an empty result (no overlap for intersect) is refused.
- **Operations.** Edit mode's changes reach the document as one operation, `mesh`
  (`id`, `part?`, `edit?`), with `edit = { tool, params?, selection }` (plain JSON), applied
  by `applyMeshEdit(geometry, edit) → { geometry, mesh, selection }` of `./mesh`: it reads
  the edit mesh, runs the tool and writes a new geometry, leaving the old one untouched,
  so undo puts the old geometry back. On a primitive or a recipe the operation first makes
  it a plain mesh, in the same step (so one undo gives the primitive back); without
  `edit` it does only that (the editor's way into edit mode on a recipe). `./doc` imports
  `src/doc/mesh-node.ts` (and with it `./mesh`) when a `mesh` or `boolean` operation first
  runs. A refused edit throws `MeshEditRejected` (`code`, the reason, and the tool's
  `usage` for the AI); the document rejects the batch with the reason and the tool's
  usage in the `SceneOpError`, whose usage is the `mesh` operation's. The edit counts
  towards the document's triangle limit like every operation.
  `describeMesh(mesh)` (`describeGeometry(geometry)`) gives the counts, faces by corner
  count, bounds, whether it is closed, the boundary edges and V − E + F, for the AI. The
  AI can use the same tools.
- **Edit mode in the editor** (`apps/scene3d/src/editmode/`, imported by the controller the
  first time edit mode is entered; nothing of it or of `./mesh` is in the editor's first
  open). **Edit mesh** in the toolbar (the `box` icon, pressed while edit mode is on) or
  `Tab` on the viewport or the editor enters it on the one selected primitive, recipe or
  model; with another selection Tab moves the focus as usual, so the panels stay reachable
  by keyboard, and **Edit mesh** shows a note saying what to select. On a primitive or a recipe a
  notice says that it becomes a plain mesh and that undo turns it back (**Edit mesh**,
  Enter, or **Cancel**, Escape, Tab). A primitive becomes a plain mesh with its first edit,
  in that edit's undo step, since its geometry is already the mesh; a recipe becomes one
  (`{ op: 'mesh', id }`, its own undo step) when the notice is accepted, since its parts
  are merged first. A model with several parts edits part 1, and a Part list in the status
  line chooses another. `Tab`, Escape or **Done** leave it; leaving changes nothing.
  Over the viewport: a tool strip (Vertices, Edges, Faces; Extrude, Inset, Bevel, Loop
  cut, Merge, Fill, Subdivide, Flip normals, Recalculate normals, Smooth shading, Flat
  shading; Delete or dissolve, a small menu: Delete vertices, Delete edges, Delete faces,
  Dissolve; Done), a tool's panel, and the status line (`Vertices 2/8 · Edges 1/12 · Faces
0/6`: selected and all; during a preview, of the preview). A click selects the element
  of the mode under it (Shift adds or removes, Alt on an edge takes its loop); a click on
  nothing clears the selection; a drag that starts on empty space (no element and no face
  of the mesh under it) is box select (Shift adds), and the orbit does not see it; a drag
  that starts on the mesh orbits. The toolbar's Move, Rotate and Scale put the view's gizmo
  on the selection's centre: a drag shows live and is one `transform` edit. A tool with
  parameters opens its panel (number fields that take dragging, a choice, a check box)
  and previews live on the mesh without history; **Apply** (Enter) is one `mesh`
  operation, so one undo step, and keeps what the tool made selected; **Cancel** (Escape)
  puts the mesh back. A refused value shows the tool's reason in the panel and turns
  Apply off. A tool without parameters runs at once, or shows its reason in the panel.
  The panels' parameters: Extrude `distance` (0.2 m) and Each face on its own; Inset
  `distance` (0.05 m) and Each face on its own; Bevel `width` (0.05 m) and `segments`
  (1 to 8); Loop cut `cuts` (1 to 16) and `slide`; Merge at Center, Last selected or By
  distance (`distance`). Undo and redo while a panel is open cancel it first.
- **Key map in edit mode** (it replaces the object-mode keys that clash; the others keep
  working: Q, W and R choose Select, Move and Scale, undo and redo; Rotate, whose `E` is
  Extrude here, is `T`; the tool tips write the platform's own modifier through
  `platformShortcuts`, `⌘B` on a Mac and `Ctrl+B` elsewhere, as the shell does):

  | Key                    | Edit mode                                                   | Object mode                                                          |
  | ---------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------- |
  | `Tab`                  | leave (enter, from object mode)                             | enter edit mode (one mesh node selected; else the next control)      |
  | Escape                 | cancel the panel, close the Delete menu, or leave           | close a drawer, else leave a camera's view, else clear the selection |
  | Enter                  | apply the panel                                             |                                                                      |
  | `1`, `2`, `3`          | vertex, edge, face mode                                     |                                                                      |
  | `Ctrl/⌘+A`             | select all, or none when all is selected                    | select every node                                                    |
  | `L`                    | select linked                                               |                                                                      |
  | `T`                    | the Rotate tool (the gizmo on the selection)                |                                                                      |
  | `E`                    | Extrude                                                     | Rotate                                                               |
  | `I`                    | Inset                                                       |                                                                      |
  | `Ctrl/⌘+B`             | Bevel                                                       |                                                                      |
  | `Ctrl/⌘+R`             | Loop cut                                                    |                                                                      |
  | `M`                    | Merge                                                       |                                                                      |
  | `F`                    | Fill                                                        | Frame selection                                                      |
  | `X`, Delete, Backspace | the Delete or dissolve menu                                 | delete the object                                                    |
  | `Ctrl/⌘+D`, arrows     | nothing (no duplicating or nudging the object being edited) | duplicate, nudge                                                     |

- **Boolean in the editor:** with exactly two mesh nodes selected (and not in edit mode)
  the toolbar's **Boolean** (the `blend` icon; always in its place, off with its tip
  otherwise, so the buttons after it never move) opens a menu of Union, Subtract the second
  from the first, and Intersect: one `boolean` operation, the first selected node keeps
  the result and stays selected. The outliner's context menu lists the same three under
  a Boolean heading.
- **Overlay** (`src/view/edit-overlay.ts`, `EditOverlay`; `SceneView.editOverlay()` imports it
  the first time edit mode opens, so neither the viewer nor the editor's first open holds
  it): over the document it draws the edited part's vertices (points, in vertex mode),
  edges (line segments) and selected faces (tinted), in the accent colour (the view's
  `accent` token) when selected and `--text-muted` otherwise. What the camera cannot see
  is left out: faces turned away, and the vertices and edges only they use; the overlay
  draws without the depth test, so lines never fight with the surface. `show(object,
mesh, selection)` shows a mesh (null hides it); `pick(x, y, mode)` gives the vertex or
  edge nearest a canvas point within 8 pixels, or the nearest face under it;
  `projectedPoints()` gives what `boxSelect` takes; `onDrag(listener)` puts the view's
  own gizmo (the editor's Move, Rotate or Scale tool) on a handle at the selection's
  centre, and reports each drag as the 16 numbers of one matrix in the part's space
  (`done` at its end); the view routes that handle's drags to the overlay and not to
  `onTransform`. The parts without a renderer (`projectVertices`, `frontFaces`,
  `frontVertices`, `frontEdges`, `nearestVertex`, `nearestEdge`, `faceAt`,
  `pickElement`, `pickSelection`, `dragMatrix`) are exported and tested in Node
  (`tests/view-edit.test.ts`).
- **Limits.** Edit mode opens meshes up to 200,000 triangles; a larger one says so, and
  no tool makes a mesh larger than that. Loop cut, extrude and bevel on a 50,000-face
  mesh take well under a second.

Acceptance (`packages/scene3d-core/tests/mesh*.test.ts`): `a cube converts to six quads
and back to twelve triangles`, `extruding a face adds its side faces and keeps the mesh
closed`, `a bevel of one cube edge gives the expected vertex and face counts`, `a loop
cut through a cube ring adds four vertices per cut`, `merge by distance welds a seam`,
`dissolving an edge joins its two faces`, `every tool undoes to the same geometry`,
`a boolean subtract of two boxes is one closed mesh`, `a boolean result keeps the first
object’s material, and it can be changed`, `a mesh past the limit is refused`.

Acceptance (`apps/scene3d/tests/editmode.test.ts`, the real `SceneDoc` and a view without
WebGL): `tab enters and leaves edit mode`, `extrude from the tool strip is one undo step`,
`a refused bevel shows its reason`, `edit mode stays out of the editor's first open`,
`boolean of two cubes leaves one node`. E2E (`e2e/web/scene3d-editmode.spec.ts`): `a cube's
top face is extruded and the scene saves`.

Acceptance (`packages/scene3d-core/tests/doc-mesh.test.ts`): `a mesh operation is one undo
step and undo restores geometry and node data`, `entering edit on a primitive makes it a
plain mesh in the same step`, `a refused edit rejects the batch naming the usage`; the
boolean in `tests/mesh-boolean.test.ts`.

## Phase 2: 3D in the other editors

- **Slides and Design:** a **3D model** element (`type: 'model3d'`) holding a GLB, an
  orbit camera and a poster picture drawn with `./render`; the poster stands wherever WebGL
  is not running, one shared live view runs only while the model is turned (double click,
  like cropping a picture); **Edit in 3D editor** opens the GLB in a linked tab, like Edit
  picture. PowerPoint: written and read as `am3d:model3d` with the poster as the fallback
  picture ([pptx-3d.md](pptx-3d.md)). The full section: [scene3d-embed.md](scene3d-embed.md).
- **Docs:** a rendered picture whose scene is kept beside it, written as Word 365's own
  `am3d:model3d` with the picture as its fallback, so **Edit in 3D editor** opens the scene
  again; Word and other programs see the picture. The full section: [docs-model3d.md](docs-model3d.md).
- **Websites** (exported sites): the element becomes a `<canvas>` with a small viewer
  script and the GLB, both served from the exported site itself, with the rendered
  picture as the poster and the fallback without WebGL or JavaScript; the page stays
  CSS-responsive and makes no third-party request.
- **Video** (decided 2026-11-12, KISS): a **3D clip** is the 3D model element (`model3d`,
  [scene3d-embed.md](scene3d-embed.md)) on a scene of a video document
  ([video.md](video.md)); no second element and no second renderer.
  - **Stored:** the element as in Slides and Design: the GLB, the orbit camera, the poster.
    The GLB carries its animation as the 3D editor saved it (the scene clip and which
    model clips play, with their trims, speeds and loops); **which clip plays is chosen in
    the 3D editor** (Edit in 3D editor, the timeline's clip toggles), so the video plays
    what the 3D editor plays. A file never edited there plays as the 3D editor opens it.
    One field more, read only in a video document: `turn` (degrees a second about the
    camera's target, -360 to 360; absent or 0: the camera stands still), the camera keyed
    by time in its simplest form. The Video editor edits it in the 3D model's toolbar as
    "Turn speed (°/s)" (owner decision, 2026-11-12; [video.md](video.md), 12).
  - **Time:** the element's time ([video.md](video.md), 1) places it on the scene; its
    motion runs on the element's own clock, from its `time.start` (else its group's, else
    the scene's start). At `s` seconds on that clock the animation is posed at `s` modulo
    the **loop length** (the scene clip's duration when it has keys, else the longest
    played length of a playing model clip, `(end - start) / speed`; 0 when nothing plays:
    the rest pose), and the camera is the element's with `azimuth + turn · s`.
  - **The scene's camera** (lead decision, 2026-11-13, KISS, no new UI): when the GLB's
    active camera (`activeCamera` in its saved scene) is a perspective camera with keys in
    the scene clip on the camera or any of its ancestors (a camera on an animated dolly),
    the clip is drawn from that camera, posed by the `Player` at the same time, with the
    element's aspect (one camera per clip, set from the scene's every frame), and `turn` is ignored for it; a camera move is the
    scene's only motion in scenes such as a dolly. The same holds wherever a 3D clip plays:
    the Video editor's preview, the MP4 and WebM export (both `openModelClip`), and the
    HTML and HyperFrames exports' live viewer (`clipPlan`'s `camera`, checked against
    `openModelClip` in `clip-plan.test.ts`). Any other GLB is drawn from the element's camera as above. A
    camera-only animation is a glTF animation, so the clip moves (`glbAnimated`).
  - **Moving or still:** a 3D model whose GLB has animations or whose `turn` is not 0
    moves; any other is its poster, as on every page (`modelMoves`).
  - **Drawing a frame** (`@gladoffice/scene3d-core/embed/clip`, three.js, loaded only when
    a video draws a moving 3D model): `openModelClip({ glb, matrix?, camera, turn?, width,
height })` opens the GLB as the 3D editor opens it (`SceneDoc.open`) with its
    `Player`, and draws on one stage of `./render` (`openStage`: transparent, the poster's
    neutral rig, Neutral tone mapping and sRGB, no ground; the scene's ambient light is
    left out, as the poster has none). The clip's `pose(seconds)` poses the scene
    (`Player.seek`) and returns what a frame draws (`{ root, camera }`) without a
    renderer; `frame(seconds)` poses, draws and copies the picture into a 2D canvas of the
    clip's own, which holds it until the next frame, so the caller may read it later in
    another task. `loop` is the loop length, `dispose()` lets the WebGL context and the
    scene go. A browser without WebGL rejects with core's `RenderError` `'webgl'`, and the
    caller shows the poster. The pure parts are in `./embed`: `turnedCamera(camera, turn,
seconds)`, `glbAnimated(bytes)` and `modelMoves(bytes, turn)`; a video's first open asks
    artboard's at-rest copy of the last two (`packages/artboard/src/model3d/moves.ts`, checked
    against core's), as it loads nothing of core.
  - Acceptance (`packages/scene3d-core/tests/embed-clip.test.ts`): `a 3D clip poses the
GLB's playing clip at the element's time and loops it`, `a 3D clip plays what the 3D
editor saved: its scene clip and only its playing model clips`, `a turning 3D clip moves
its camera about the target by turn degrees a second`, `a model without animation or
turn does not move`, `a 3D clip frame is drawn on one stage and copied to the clip's own
canvas`, `a 3D clip whose active camera has keys is drawn from that camera, turn ignored`.
  - **In the Video editor** ([video.md](video.md), 12): the clip is added, timed, previewed
    and exported as any element of a scene. Its HTML and HyperFrames exports play it live with
    the exported websites' viewer on the page's own clock (video.md, 12), planned from the
    GLB as `openModelClip` plays it (`packages/artboard/src/model3d/site/clip-plan.ts`).
    In the browser (`e2e/web/video-model3d.spec.ts`): `a 3D model in a video plays its
animation and the exported MP4's frames change`.
