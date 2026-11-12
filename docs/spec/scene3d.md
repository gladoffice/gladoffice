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

`renderPicture(doc, { camera?, width, height, format: 'png' | 'jpeg' | 'webp',
background: 'scene' | 'transparent', samples? })` draws the scene from the active (or
named) camera, or from the current view when the scene has none, on an off-screen
`WebGLRenderer`, and returns the picture's bytes. Width and height are 16 to 8192 pixels
and are limited by the device (`MAX_RENDERBUFFER_SIZE`); a larger request is an error
that names the limit. Antialiasing is the renderer's multisampling. Shadows are on for
the render (soft shadow maps) and for the editor's "Rendered" shading. Transparent
backgrounds are PNG or WebP only.

In the editor: **Render picture** opens a small dialog (size presets 1920 × 1080,
1080 × 1080, 1080 × 1920, 3840 × 2160 and custom; format; transparent background) and
exports the picture through the shell (`exportFile`).

Acceptance: `the render size is checked against the limits`, `a transparent JPEG is
refused` (unit); `a render of the default scene is a PNG of the asked size with the cube
in the middle` (E2E).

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

## Phase 2 (outline; each part gets its section before work starts)

- **Modelling:** an edit mode on one mesh: vertex, edge and face selection; move, extrude,
  bevel, loop cut, merge, delete; boolean between two objects (the CSG module). Our own
  half-edge mesh in `./mesh`, converted to and from `BufferGeometry`.
- **Animation:** a timeline with keyframes on transform, visibility, material and light
  properties, written as glTF animations; playing skinned and morph-target animations a
  model brings; choosing and trimming clips.
- **Video export:** frames of the render through WebCodecs to MP4 or WebM (the video
  line's muxers).
- **PowerPoint 3D:** a `.glb` in a pptx as PowerPoint 365 writes it (`am3d:model3d` with
  a fallback picture), read and written by the pptx engine's GladOffice layer; a 3D
  element in Slides and Design shown with `./view`.
- **3D in Docs, websites and Video:** a rendered picture with the scene kept beside it
  for editing again (Docs); a `<canvas>` with a small viewer script served from the
  exported site itself (websites); a clip (Video).
