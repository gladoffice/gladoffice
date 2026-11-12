<!-- SPDX-License-Identifier: Apache-2.0 -->

# 3D editor (Beta)

Owner decisions, 2026-11-11 (`TODO.md`, Beta, 3D editor). The 3D editor is a scene and
animation editor. It is not a modelling program like Blender: the user places models,
gives them materials, lights and cameras, and renders pictures. It lives on the `beta`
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

| Subpath    | Folder        | Holds                                                                                            | DOM or WebGL |
| ---------- | ------------- | ------------------------------------------------------------------------------------------------ | ------------ |
| `./io`     | `src/io/`     | glTF, GLB, OBJ and STL readers; GLB, OBJ and STL writers; model statistics; decoders (on use)    | no           |
| `./view`   | `src/view/`   | the WebGL view the viewer and the editor share: renderer, orbit, grid, axes, light rig, theme    | yes          |
| `./doc`    | `src/doc/`    | the scene document, node kinds, operations, undo, saving and opening with GladOffice extras      | no           |
| `./recipe` | `src/recipe/` | parametric objects: the recipe format, expressions, building geometry, CSG (on use), the gallery | no           |
| `./render` | `src/render/` | rendering a picture of a scene from a camera                                                     | yes          |

`./io`, `./doc` and `./recipe` run in Node (unit tests, the CLI). The viewer imports only
`./io` and `./view`; nothing of `./doc`, `./recipe` or `./render` is in its first open.

## Kind, files and the shell

- **Kind id:** `scene3d`. Name in the interface: **3D** (Home card, tab tile, New menu).
  The viewer keeps the kind `model`.
- **Native format: GLB.** A new scene is `Untitled.glb`. The editor opens `glb`, `gltf`
  (self-contained), `obj` and `stl`; a file that is not GLB opens as a new scene holding
  that model and saves as GLB beside the original (as Audio does for formats it does not
  write).
- **Open with:** `glb`, `gltf`, `obj` and `stl` keep the 3D model viewer as their first
  editor and list the 3D editor second (`editors: ['model', 'scene3d']`,
  `apps/web/src/file-kind.ts`). The viewer's File row gets **Edit in 3D editor**, which
  opens the same file in a 3D editor tab.
- **Kind colour** (to be confirmed by the owner): a saturated orange, the strong sibling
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
  each loaded on use) and Picture (Render below).

## The view (`./view`)

The viewer's `ModelScene` moves to core as `SceneView` and keeps its behaviour
([viewers.md](viewers.md), 3D model): rendering on demand, orbit, pan and zoom with
mouse, touch and keys, Reset view, wireframe, the neutral light rig, grid and axes, theme
tokens for background and grid. The editor adds through options, not a second class:

- `SceneView` shows any `Object3D` root and never owns it (the document does).
- `setCamera(camera | null)`: look through a scene camera, or the free orbit camera.
- `pick(x, y)`: the id of the nearest selectable node under a canvas point, or `null`.
- `select(ids)`: outlines the selected nodes (a `BoxHelper` per node in the accent
  colour; no post-processing pass).
- `gizmo(mode)`: `'move' | 'rotate' | 'scale' | null` with three.js `TransformControls`
  on the selection (loaded with the editor, not with the viewer); a drag reports
  `onTransform(id, { position, rotation, scale }, done)`.
- `lights: 'rig' | 'scene'`: the neutral rig, or only the scene's own lights; the editor
  uses the rig until the scene has a light, the Render picture always uses `'scene'`
  with the rig as the fallback for a scene without lights.
- Helpers for lights and cameras (three.js helpers) are drawn in the editor only and are
  never exported or rendered.

The API: `new SceneView(root, { lights?, helpers?, ground?, onTransform? })` (`ground`: a
fixed 20 m grid at y = 0 and Reset view framing the whole scene, for the editor; the
viewer passes no options), `attach(host)`, `resetView()`, `setView('front' | 'right' |
'top')`, `frame(ids?)` (the selection, or the whole scene), `setWireframe`, `setGrid`,
`setAxes`, `setLights(mode)`, `setCamera`, `pick(x, y)` (CSS pixels from the canvas's
corner), `select(ids)`, `gizmo(mode): Promise<void>` (loads `./view/gizmo.ts` on first
use), `snap(metres | null, degrees | null)`, `refresh()` (the editor calls it on every
document change: outlines, helpers and the gizmo follow), `render()`, `focus()`,
`dispose()`. While a gizmo drag runs the node follows it and `onTransform(…, false)`
reports each change; at its end the node is put back where the drag started and
`onTransform(…, true)` reports the end, so that the editor's `transform` operation
records the start for undo. The parts without a renderer (`pickAt`, `pickId`, `nodeIdOf`,
`findNode`, `selectionChange`) are exported and tested in Node.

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
  apply(ops: SceneOp[], label?: string): Promise<void> // one undo step; rejects the whole batch on a bad op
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

`./doc` also exports `SceneOpError` (`index`, `op`, `reason`, `usage`), `LIMITS` and
`primitiveDefaults` (each shape's parameters and defaults, for the editor's size fields),
and the types `SceneOp`, `SceneNode`, `NodeSpec`, `NodeData`, `NodeKind`,
`PrimitiveShape`, `MaterialSpec`, `LightProps`, `CameraProps`, `SceneSettings`,
`SceneChange`, `Recipe` and `RecipeBuilder`. `SceneNode` is `{ id, kind, name, visible,
position, rotation, scale, children }` plus, by kind, `shape` and `params` (with the
defaults filled in) and `material` (primitive), `recipe` (the recipe's name) and `params`
(recipe), `slots` (a model's material names), `light` (`{ light, color, intensity, range,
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
needs to undo itself (inverse operations, or the detached object for a removal).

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
`map` is an asset id of a picture (`doc.addAsset`), or `null` to remove it. Phase 1 has
the base colour texture only.

Limits: 10,000 nodes; 5,000,000 triangles in a document (the operation that would pass
it is rejected); 100 undo steps.

### Saving and opening

- `save()` writes a GLB with three.js `GLTFExporter`. Lights use `KHR_lights_punctual`;
  cameras are glTF cameras. Each of our nodes carries `extras.gladoffice` (`NodeData`),
  and the scene carries `extras.gladoffice` with `{ version: 1, background, ambient,
ambientColor, activeCamera }`. A primitive or a recipe is written as its mesh, so
  Blender and every other program read the file as plain geometry.
- `open()` reads through `./io`. A node with `extras.gladoffice` becomes that kind again,
  and its geometry is built from `shape`, `params` and `recipe`, not taken from the file,
  so it stays adjustable. Every other mesh subtree directly under the scene becomes a
  `model` node, a glTF light or camera a `light` or `camera` node. Ids missing in the
  file are minted.
- Outside files are never fetched ([viewers.md](viewers.md), 3D model). Decoders (Draco,
  meshopt, KTX2/Basis; Apache-2.0 or MIT) load only when a file needs them, from our own
  origin; until they are added the reader says which decoder the file needs.

Acceptance (`packages/scene3d-core/tests/doc*.test.ts`):

- `a new document adds every primitive resting on the ground`
- `each operation undoes and redoes to the same described tree`
- `a batch with a bad operation changes nothing and names the operation`
- `move keeps the world transform under a new parent`
- `set rebuilds a primitive's geometry from its parameters`
- `a saved document opens with the same tree, parameters, materials, lights and cameras`
- `a saved primitive is plain geometry to a reader that ignores extras`
- `a GLB without extras opens as model nodes, lights and cameras`
- `an OBJ and an STL open as one model node`
- `an operation that passes the triangle limit is rejected`
- `the viewer reads and saves through core as before` (`packages/viewer-model/tests/`, unchanged tests still pass)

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
  from `materials`, or a material object) and `name?`.

- **Expressions:** every number may be a number or a string expression over the
  parameters and the enclosing repeat indices: `+ - * / %`, brackets, unary minus,
  comparisons (`< <= > >= == !=`, giving 1 or 0), and the functions `min max abs sign
floor ceil round sqrt pow sin cos tan atan2 clamp lerp` with the constant `pi`
  (trigonometry in degrees). Our own small parser; no `eval`, no `Function`.
- **Building:** `buildRecipe(recipe, values?)` gives an `Object3D` (a group of meshes;
  parts that share a material are merged into one mesh). It is deterministic.
- **CSG** uses `three-bvh-csg` with `three-mesh-bvh` (both MIT), imported only when a
  recipe has a `csg` part, so they are in nobody's first open.
- **Limits and errors:** 2,000 parts after repeats, repeat count 500, nesting depth 16,
  200,000 triangles, expression length 200 characters. An error names the path of the
  part (`parts[1].part.size[0]`) and the reason, so the AI can fix its recipe. A value
  that is not finite, or a size that is not positive, is an error.
- **Gallery:** built-in recipes the Add menu offers and the AI reads as examples
  (`src/recipe/gallery/`, one JSON file each): table, chair, shelf, stairs, door frame,
  window wall, house, fence, gear, vase, bottle, mug, tree, rock pile, podium, arch,
  picture frame, lamp, bench, pipe elbow. Each has a name key for translation.
- **Authoring guide** for the AI and the CLI: `packages/scene3d-core/src/recipe/GUIDE.md`
  (the format, the rules, two worked examples), kept short.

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
  receives shadows during the render; a light casts them when its own `castShadow` is on
  (the Light panel's "Casts shadows"); a directional light's shadow camera is fitted to
  the scene for the render.
- **Lights:** the scene's own lights, plus the scene's ambient light; a scene without a
  light gets the neutral rig (sky and ground light, a key light over the camera's
  shoulder that casts a soft shadow).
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

In the editor: **Render picture** opens a small dialog (`apps/scene3d/src/render/`,
loaded on use; size presets 1920 × 1080, 1080 × 1080, 1080 × 1920, 3840 × 2160 and
custom; format; transparent background, off and disabled for JPEG; shadow on the ground;
Render shows "Rendering…" and a failure's reason) and exports the picture through the
shell (`exportFile`). `openRenderDialog({ target, strings, source, onPicture(bytes,
mimeType, extension), onClose })` mounts it.

Acceptance: `the render size is checked against the limits`, `a transparent JPEG is
refused` (unit); `a render of the default scene is a PNG of the asked size with the cube
in the middle` (E2E; `packages/scene3d-core/dev/render.html` renders a cube with
`renderPicture` without the app build).

## The editor (`apps/scene3d`)

One tab per scene, mounted in the shell page (`mountEditor`), with the shared File menu
and Quick access like Audio. Layout: the File row with the toolbar; the outliner on the
left; the viewport in the middle; the properties panel on the right. Under 900 px the
two panels become drawers opened from the toolbar.

- **Toolbar:** Add (primitives; Light: directional, point, spot; Camera; Parametric
  object: the gallery; Model from file; Model library); the tools Select (`Q`), Move
  (`W`), Rotate (`E`), Scale (`R`); snapping on and off (0.1 m, 15°); shading: Solid,
  Wireframe, Rendered; grid; views: Front, Right, Top, Camera; Frame selection (`F`);
  Render picture.
- **Viewport:** click selects, Shift+click adds to the selection, a click on nothing
  clears it; the gizmo follows the tool; orbit, pan and zoom as in the viewer; Delete
  removes; `Ctrl/⌘+D` duplicates; `Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z` and `Ctrl/⌘+Y` undo and
  redo; arrow keys nudge the selection by the snap step on the ground plane. A model file
  dropped on the viewport is added to the scene. A gizmo drag is one undo step.
- **Outliner:** the tree with an icon per kind; click selects; double click renames; the
  eye shows and hides; drag changes order and parent; a context menu with Duplicate,
  Delete, Group, Rename.
- **Properties:** for the selection: name; Transform (position, rotation, scale; number
  fields that accept dragging); Object (a primitive's sizes, or a recipe's parameters as
  sliders with number fields, from `min`, `max` and `step`); Material (colour, metalness,
  roughness, emissive colour and strength, opacity, double-sided, picture); Light
  (colour, intensity, range, angle, softness; casts shadows); Camera (kind, field of view
  or size, near, far; **Look through**; **Use as render camera**). With nothing selected:
  Scene (background colour, ambient light). A slider drag is one undo step.
- Every edit is one or more operations through `SceneDoc.apply`.
- **Look:** theme tokens only; the kind accent for the selected tool, the selection
  outline and primary buttons; every control has a pointer cursor and a label or a
  screen tip; the panels are reachable by keyboard.
- **Strings:** `apps/scene3d/src/locales/en.ts` is the source; the other 20 languages are
  delegated translations ([i18n.md](i18n.md)); zh-TW is generated.

Acceptance (`apps/scene3d/tests/`):

- `adding a cube from the toolbar selects it and is one undo step`
- `the outliner lists the scene and renames, hides, reorders and reparents through operations`
- `the properties panel edits transform, sizes and material as operations`
- `a recipe's parameters show as sliders within their limits and rebuild the object`
- `a gizmo drag is one undo step`
- `keys choose tools, delete, duplicate, undo and redo`
- `a new scene saves as GLB and opens again with the same tree`
- `every string has a key in every language`

E2E (`e2e/web/scene3d.spec.ts`): `a new 3D scene gets a cube and a light, saves as GLB
and opens again`, `a GLB opens in the viewer and Edit in 3D editor opens it in the
editor`, `a parametric table follows its width slider`, `Render picture exports a PNG`.

## Model library (`packages/model-library`)

A library of **CC0** models from Poly Haven, Kenney and Quaternius, like the picture
library. Only CC0 (public domain dedication): no CC-BY, no "free with credit", no
unclear licence. Every model's source is recorded.

- **Catalogue:** `packages/model-library/catalogue.json`, one entry per model: `id`,
  `name`, `tags`, `category`, `source` (`polyhaven`, `kenney`, `quaternius`), `sourceId`,
  `sourceUrl`, `author`, `licence: "CC0-1.0"`, `file` (GLB path), `bytes`, `triangles`,
  `size` (bounding box in metres), `thumb` (WebP, 256 px). `SOURCES.md` lists each pack
  with its URL, licence text location and download date.
- **Files:** each model is one self-contained GLB (textures inside, at most 1024 px,
  WebP or JPEG/PNG as the file had them; no Draco in phase 1 so no decoder is needed),
  at most 2 MB each in phase 1. Thumbnails are rendered from the GLB with our own
  renderer by the import tool.
- **Where they live:** not in git. The catalogue and thumbnails' list are in git; the GLB
  files and thumbnails are fetched by `bun run assets:fetch` like the template pictures
  and served from our own host (the picture-site pattern, [architecture.md](architecture.md),
  Pictures site; R2 later for large files). The app never asks a third-party host for a
  model.
- **Import tool:** `tools/model-library/` downloads a source pack, checks its licence
  file says CC0, converts to GLB where needed, measures, renders the thumbnail and writes
  the catalogue entry. It is run by a developer, never at runtime.
- **Browser** (`apps/scene3d/src/library/`, loaded on first use): search by name and
  tag, filter by category and source, 60 thumbnails at a time and more on scroll; a click
  adds the model at the view's centre on the ground as one undo step.
- Phase 1 target: about 300 models (Kenney and Quaternius low-poly kits first; Poly Haven
  models whose 1k GLB fits the size limit).

Acceptance (`packages/model-library/tests/`): `every catalogue entry is CC0 with a source
URL and an existing pack in SOURCES.md`, `search finds models by name, tag and category`,
`every catalogue file path and thumbnail path is unique and well formed`;
(`apps/scene3d/tests/library.test.ts`) `a library model is added on the ground as one
undo step`, `the library browser stays out of the editor's first open`.

## AI and outside agents

- Every AI control is hidden until a provider is configured ([ai.md](ai.md)). The AI
  panel's tools for a 3D scene: `scene_read` (`describe()`), `scene_apply` (operations),
  `scene_recipe_guide` (the recipe guide and a gallery example), `scene_library_search`.
  An object the user asks for ("a bookshelf, five shelves") becomes one `add` of a
  `recipe` node; the user then adjusts its sliders.
- The CLI and MCP server (`packages/cli`) get `scene_read`, `scene_apply` and
  `scene_create` on `.glb` files through `./doc` in Node (no rendering in Node in
  phase 1).
- Realistic or organic models through a 3D generation provider the user configures are
  later work (TODO.md).

## Budgets

`tools/check-web-build.mjs`:

- nothing of `apps/scene3d`, `packages/scene3d-core`, `packages/model-library`,
  three.js, `three-bvh-csg` or `three-mesh-bvh` is in the initial shell or in another
  kind's first open (the 3D viewer shares `./io` and `./view` with the editor and nothing
  else);
- the 3D viewer's first open stays within its 250 KiB Brotli;
- the 3D editor's first open (its own code, core and three.js) is at most 400 KiB Brotli
  and 12 requests until first measured, then the measured size plus a small margin;
- out of the editor's first open: the CSG modules, the OBJ and STL writers, the decoders,
  the library browser and catalogue, the render dialog, the gallery recipes.

## Phase 2: animation (`./anim`)

Animation is glTF animation: what the editor plays and writes is what every other program
reads. `packages/scene3d-core/src/anim/` (subpath `./anim`, DOM-free) holds the model and
the operations; the editor's timeline is `apps/scene3d/src/timeline/`, loaded when the
timeline is first opened.

- **Clips.** A document has clips (`AnimationClip`), each with a name and a duration. A
  clip a model file brings (skinned, morph-target or node animation) is kept as it is,
  listed under its model, and can be played, renamed, trimmed (start and end), looped and
  removed, but its keys are not edited in phase 2. The scene has one clip of its own, the
  **scene clip**, which holds the keys the user sets.
- **Tracks and keys.** A track is one property of one node: `position`, `rotation`
  (stored as a quaternion, shown as degrees), `scale`, `visible`, a material's `color`,
  `opacity`, `emissiveIntensity`, a light's `color` and `intensity`, a camera's `fov`,
  a morph target's weight. A key is a time (seconds) and a value, with an interpolation:
  `linear`, `step` or `smooth` (glTF `CUBICSPLINE` with automatic tangents).
- **Operations** (through `SceneDoc.apply`, undoable like every edit):

  | Operation    | Fields                                               | Does                                              |
  | ------------ | ---------------------------------------------------- | ------------------------------------------------- |
  | `key`        | `id`, `property`, `time`, `value?`, `ease?`          | sets a key (the present value when none is given) |
  | `unkey`      | `id`, `property`, `time`                             | removes a key; the last key removes the track     |
  | `retime`     | `id`, `property`, `from`, `to`                       | moves a key in time                               |
  | `clip`       | `clip`, `name?`, `start?`, `end?`, `loop?`, `speed?` | changes a clip's settings                         |
  | `clipRemove` | `clip`                                               | removes a clip                                    |
  | `duration`   | `seconds`                                            | the scene clip's length (1 to 600 s)              |

- **Playing.** `Player` (`./anim`): one `AnimationMixer` on the document root; the scene
  clip and the chosen model clips play together; `seek(time)` poses the scene exactly
  (deterministic, for rendering frames). The frame rate of the timeline is 30 by default
  (24, 25, 30, 60).
- **Auto key.** With Auto key on, a change of a keyable property at the playhead sets a
  key in the same undo step as the change.
- **Timeline** (a panel under the viewport, closed until opened): play, pause, loop, the
  playhead, a row per animated node with its tracks, keys as diamonds that drag in time,
  copy and paste of keys, the clip list of each model with play toggles, zoom of the time
  axis. Keys: Space plays and pauses, `K` sets a key on the selection's transform,
  `,` and `.` step a frame.
- **Saving.** Clips are written by `GLTFExporter` (`animations`); the scene clip is
  marked in the scene's extras (`gladoffice.sceneClip` = its name) and every clip's
  loop, speed and trim in `gladoffice.clips`. Opening reads them back.

Acceptance (`packages/scene3d-core/tests/anim*.test.ts`): `a key at the playhead is one
undo step and reads back at that time`, `seek poses position, rotation, scale and
visibility between keys by their interpolation`, `removing the last key removes the
track`, `a model's skinned and morph clips play and are kept on save`, `the scene clip
saves as a glTF animation and opens with the same keys`, `auto key adds the key in the
edit's undo step`. Editor (`apps/scene3d/tests/timeline*.test.ts`): `the timeline lists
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

Acceptance: `frames are rendered at exact clip times` (unit, with a fake renderer),
`export lists only the formats this browser encodes`; E2E `a two-second animation exports
as a WebM with the asked size and length`.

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
  Vertex, edge and face modes (`1`, `2`, `3`); click, Shift+click (`combineSelection`,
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

- **Boolean** is an object-mode command between two mesh nodes: union, subtract or
  intersect through the CSG module (`./recipe`'s), giving one mesh node. It belongs to
  `./recipe` (its acceptance test stays a `test.todo` in `tests/mesh.test.ts` until it
  is wired there).
- **Operations.** Edit mode's changes reach the document as one operation, `mesh`
  (`id`, `edit`), with `edit = { tool, params?, selection }` (plain JSON), applied
  by `applyMeshEdit(geometry, edit) → { geometry, mesh, selection }` of `./mesh` (loaded
  on use by `./doc`): it reads the edit mesh, runs the tool and writes a new geometry,
  leaving the old one untouched, so undo puts the old geometry back. A refused edit
  throws `MeshEditRejected` (`code`, the reason, and the tool's `usage` for the AI).
  `describeMesh(mesh)` (`describeGeometry(geometry)`) gives the counts, faces by corner
  count, bounds, whether it is closed, the boundary edges and V − E + F, for the AI. The
  AI can use the same tools.
- **Limits.** Edit mode opens meshes up to 200,000 triangles; a larger one says so, and
  no tool makes a mesh larger than that. Loop cut, extrude and bevel on a 50,000-face
  mesh take well under a second.

Acceptance (`packages/scene3d-core/tests/mesh*.test.ts`): `a cube converts to six quads
and back to twelve triangles`, `extruding a face adds its side faces and keeps the mesh
closed`, `a bevel of one cube edge gives the expected vertex and face counts`, `a loop
cut through a cube ring adds four vertices per cut`, `merge by distance welds a seam`,
`dissolving an edge joins its two faces`, `every tool undoes to the same geometry`,
`a boolean subtract of two boxes is one closed mesh`, `a mesh past the limit is refused`.

## Phase 2: 3D in the other editors

- **Slides and Design:** a **3D model** element (`type: 'model3d'`) holding a GLB (a
  document resource like a picture), a camera and a size; drawn on the canvas with
  `./view` when the element is on screen (one shared renderer for all 3D elements of a
  page; a rendered picture stands in while it loads, in thumbnails and in exports that
  are pictures or PDF). Double click opens **Edit in 3D editor** (a linked tab, like Edit
  picture); orbit inside the element sets its camera. PowerPoint: written and read as
  `am3d:model3d` with the rendered fallback picture ([pptx-3d.md](pptx-3d.md)).
- **Docs:** a rendered picture whose scene is kept beside it (the GLB as an embedded
  part named by the picture's extension data), so **Edit in 3D editor** opens the scene
  again; Word and other programs see the picture.
- **Websites** (exported sites): the element becomes a `<canvas>` with a small viewer
  script and the GLB, both served from the exported site itself, with the rendered
  picture as the poster and the fallback without WebGL or JavaScript; the page stays
  CSS-responsive and makes no third-party request.
- **Video:** a scene's animation rendered as a clip (Video export above) and placed on
  the Video editor's track.
