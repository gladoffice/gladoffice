<!-- SPDX-License-Identifier: Apache-2.0 -->

# 3D models in Slides and Design

Phase 2 of the 3D editor ([scene3d.md](scene3d.md), Phase 2: 3D in the other editors). A
**3D model** element in Design, Website & App and Slides (`packages/artboard`), written to
and read from PowerPoint 365's 3D model ([pptx-3d.md](pptx-3d.md)). Decisions made for this
lane (2026-11-12), all KISS:

- The element keeps the model as one GLB and a **poster**: a picture of it from its camera.
  The poster is what every page shows; WebGL runs only while the user turns the model.
- Nothing of three.js or `@gladoffice/scene3d-core` is in Design's or Slides' first open:
  they load when a 3D model is inserted, turned, replaced or edited, or when a poster has to
  be drawn again.
- **Without the 3D switch** (owner approval, 2026-11-25; [fly-through.md](fly-through.md),
  3.2): Slides and Website & App offer Insert › 3D model (a file or From the model library),
  Turn, the views, Replace model, the poster, PowerPoint 3D and the `addModel3d` op whatever
  `FEATURE_3D` says (`offersModel3d`, `src/model3d/host.ts`); Design offers the insert and
  Replace model only with the switch on. Edit in 3D editor, the 3D editor and the 3D kind
  stay behind the switch ([scene3d.md](scene3d.md), Feature switch). The model library's
  browser (`pickModel` and its strings and catalogue) is in every build, loaded on use; its
  scenes browser is not.
- Docs keeps a 3D model as a picture with the model beside it: [docs-model3d.md](docs-model3d.md).
  The framework-free parts named below (`camera.ts`, `glb.ts`, `draw.ts`, `live.ts`, the file
  reader) live in `@gladoffice/scene3d-core/embed`; artboard's files re-export them.

## The element (`type: 'model3d'`)

```ts
interface Model3dCamera {
  azimuth: number // degrees about +Y; 0 looks from +Z (the front), 90 from +X (the right)
  elevation: number // degrees above the horizon, -89 to 89
  distance: number // metres from the target, > 0
  fov: number // vertical field of view, degrees, 5 to 120
  target: [number, number, number] // the point looked at, metres
}

interface Model3dElement extends ElementBase {
  type: 'model3d'
  src: string // the GLB, `data:model/gltf-binary;base64,…`
  camera: Model3dCamera // an orbit camera; up is always +Y
  bounds: { center: [number, number, number]; radius: number } // the model's bounding sphere, metres
  poster?: string // `data:image/png;base64,…`, transparent, drawn from `camera`
  posterOf?: string // the view the poster was drawn for (`posterKey`); another view: stale
  matrix?: number[] // 16 numbers, column-major: the GLB's coordinates to the scene (PowerPoint's am3d:trans)
  pptx?: Record<string, unknown> // the PowerPoint block's other parts, written back as they came
  interactive?: boolean // Interactive on the web: the exported website turns it (off by default)
  autoRotate?: boolean // with `interactive`: it turns by itself on the web (off by default)
  turn?: number // a video's 3D clip: degrees a second about the target, -360 to 360 (scene3d.md, Video)
}
```

- **In a video** (a video document's scene; [scene3d.md](scene3d.md), Phase 2: 3D in the
  other editors › Video) the element is a **3D clip**: its GLB's animation plays and its
  camera turns by `turn` on the element's clock; the other kinds ignore and keep `turn`.
  A GLB whose active scene camera has keys plays from that camera instead, `turn` ignored
  ([scene3d.md](scene3d.md), Phase 2 › Video, The scene's camera).

- **Resource.** The GLB is a data URL in the element, as a video's bytes are (Video and
  audio, [editors.md](editors.md)); a `.glad` file carries it inline. No background: the
  model is drawn over the page. The frame is the element's `x`, `y`, `width`, `height` and
  `rotation`; the model is never stretched: the camera's aspect is the frame's.
- **Camera.** An orbit around `target`: the eye is at `target + distance ·
(cos e · sin a, sin e, cos e · cos a)`, looking at `target` with +Y up, its vertical field
  of view `fov`. `fitCamera(bounds, aspect, view)` frames the bounding sphere from a view:
  `front` (0°, 0°), `left` (-90°, 0°), `top` (0°, 89°) and `threeQuarter` (40°, 24°, the 3D
  viewer's Reset view direction); the distance is `radius / sin(min(vertical, horizontal
fov) / 2) · 1.1`, the field of view 45°. **Reset view** is `threeQuarter`.
- **Bounds** are read from the GLB without three.js (`glbBounds`: each mesh's `POSITION`
  accessor `min` and `max`, which glTF requires, through the node transforms), so the CLI and
  the AI can frame a model in Node.
- **Poster.** `posterKey(el)` is the camera and the frame's aspect, rounded. The poster is
  stale when `posterOf` is not the element's key (a camera change, a resize to another
  aspect, a replaced model). A stale or missing poster is drawn again with core's
  `renderPicture` (`./render`) when the element is on the page shown in the editor: PNG,
  transparent, the frame's size times two (16 to 2048 pixels on each side), the neutral rig
  (the model brings no lights), no ground shadow. A model with KTX2 pictures is read with
  the page's one renderer (the live turn's, `sharedRenderer` of `draw.ts`), as a 3D clip's
  frames are, so its pictures are transcoded rather than drawn black. The new poster is a change that makes no
  undo step (`noHistory`): undo brings back the camera with the poster drawn for it. Posters
  are cached by GLB and key for the session, so undo, redo and duplicates draw nothing.
  `renderPoster(el, { draw })` takes the drawing function as an option; the default loads
  `@gladoffice/scene3d-core/embed/draw` (three.js, core's `./io` and `./render`) on first use.
- **Wherever WebGL is not running** the poster is the element: the canvas, thumbnails, the
  slide sorter, Present, print, PNG, JPEG, PDF, SVG (an `<image>`) and video exports, and the
  HTML export. While a poster is missing a light frame with a cube icon stands in; the poster
  stretches over the frame (as PowerPoint's fallback picture does) until it is drawn again.

## On the canvas

- **Turning the model** (like cropping a picture): a double click on the element, or
  **Turn** in its toolbar, enters orbit mode. The poster gives way to a live `<canvas>`:
  drag turns the model (azimuth and elevation), the wheel moves the camera nearer or
  farther (the target stays: **View** frames it again). **Done**, Escape, or selecting
  anything else ends it; the camera then changes in one undo step (one `updateElements`) and
  the poster is drawn again. The element does not move or resize while it turns: its
  resize and turn handles are hidden, as while cropping.
- **One renderer.** Only the element being turned is live, so one shared `WebGLRenderer`
  (`src/model3d/live.ts`, transparent, Neutral tone mapping and sRGB as `./render` draws, the
  same neutral rig) serves the whole editor; it is made on the first turn and kept. Other 3D
  elements, selected or not, show their posters. (A live view for every selected or
  hovered model, and auto-rotation, are left out: the poster looks the same.)
- **Why not `SceneView`.** Core's `SceneView` clears to the theme's `--canvas` colour, has
  no transparent mode, and keeps its orbit camera private; the live view needs a
  transparent background and a camera it sets and reads. `live.ts` is a small three.js
  view on core's `./io` until `SceneView` takes `{ background: 'transparent' }` and a
  camera getter and setter (requested from the core lane).

## Insert and properties

- **Insert › 3D model** (Elements panel, its own section): a `.glb`, `.gltf` (self-contained),
  `.obj` or `.stl` file, read by core's `loadModel`. A GLB is kept as it is unless it names a
  picture outside itself (its pictures left blank on reading); that GLB and the others are
  written as GLB (`saveModel(object, 'glb')`), so the element never names an outside file
  (the `.glad` reader refuses one, and an exported site would fetch it). Replace model reads
  its file the same way. The element is centred, 40 % of the page wide
  at most (4:3), framed from `threeQuarter`, its poster drawn before it appears. A file core
  cannot read shows "Could not import {name}".
- **From the model library** (a second button in that section): the host's
  `pickLibraryModel(): Promise<{ name, bytes } | null>` (`ArtboardEditorContext`, kept in
  `src/model3d/host.ts` while the editor is mounted) resolves with the model the user
  picked, or null when the browser was closed; the model is then inserted as a file would
  be. Without the hook the button is hidden. The island (`src/island.ts`) provides it with
  `pickModel` of `@gladoffice/scene3d/library` (`apps/scene3d/src/library/pick.ts`), imported
  on the first click: the 3D editor's own library browser (`openLibraryBrowser`) in a
  window-covering layer inside the editor's root. The grid scrolls inside the dialog so
  its close button stays in view. The browser takes the editor's theme, with its
  strings loaded for the language through the 3D editor's `stringsFor` (no 3D editor needs
  to be mounted) and `--accent` set to the host's kind accent (`var(--color-brand-600)`):
  the browser itself names no kind colour. The picked model comes back as `<name>.glb`.
- **Toolbar** (the 3D model's context toolbar): **Turn** (orbit mode), **View** (Reset view,
  Front, Left, Top, Three-quarter: one undo step each), **Replace model** (a file as Insert
  takes it; the camera is framed again from `threeQuarter`), **Edit in 3D editor**.
- **Edit in 3D editor** is Edit picture's linked tab ([image-editor.md](image-editor.md),
  Linked tab; [shell.md](shell.md), Linked tabs) for a 3D model: it calls the host's
  `openLinked` (`linkHost.openLinked`) with the GLB as `<name>.glb` (`model/gltf-binary`,
  `src/model3d/linked.ts`, which takes the element lookup and the data URL from the
  picture's `src/media/linked.ts`). Save (Ctrl/⌘+S) in that tab puts the new GLB back by the
  element's id as one undo step of the host, keeping the camera, frame and options, with
  new bounds and no poster (it is drawn again from the kept camera when the element is
  shown). A file that is not a GLB changes nothing. Everything else is the picture's: the
  "Linked to <document>" chip, Save As saving a file, the host's notice after a save ("3D
  model updated from its editing tab", with Undo), "The 3D model is no longer in
  <document>" with Save As when the element is gone (undoing the deletion makes Save work
  again), the host closing (the tab becomes an ordinary unsaved 3D tab), and the question
  before closing a host whose linked tab has unsaved changes. Without `openLinked` the entry
  is hidden. The right-click menu has Turn and Edit in 3D editor.
- **The shell** (`apps/web/src/lib/linked-tabs.svelte.ts`) opens a linked file in an
  editor that saves: `linkedKindFor(file)` (`apps/web/src/file-kind.ts`) is the file's
  kind, or, when that is a viewer (the 3D model viewer, the first editor of `.glb`), the
  first editor of its format that is not one, so a linked `.glb` always opens in the 3D
  editor (`scene3d`). The 3D editor needs nothing of its own: it opens and saves GLB.
- Picture commands (crop, recolour, effects, mask, flip) do not apply to a 3D model.

## Files

- **`.glad`** (schema 6): `model3d` is an element type. A file whose 3D model has no GLB
  data URL as `src`, whose GLB names a buffer or picture by an address instead of a `data:`
  URL (three.js would fetch it wherever the model shows, an exported website included;
  security review 2026-11-13), or no camera of finite numbers does not open (as a clip that
  plays from outside the file); the camera is clamped into its ranges; `bounds` that are not a finite
  centre and a positive radius become `{ [0, 0, 0], 1 }`; a `poster` that is not a PNG, JPEG
  or WebP data URL, a `matrix` that is not 16 finite numbers and a `pptx` that is not a plain
  object are dropped; a `turn` that is not a finite number or is 0 is dropped, one past
  ±360 is cut to it.
- **HTML and website export:** the poster as an `<img>` (written as a file under `assets/`
  like every picture), always: it is the first paint and the fallback without JavaScript
  or WebGL, and it is sized by the page's CSS like any picture. A model whose
  **Interactive on the web** option is on also turns in the exported website (Live 3D on
  exported websites, below); otherwise the GLB is not written.
- **PowerPoint export** (`packages/pptx-artboard`, `src/model3d-element.ts`): the element is
  written with `writeModel3d` as `am3d:model3d` with the poster as the fallback picture
  (`ppt/media/model3dN.glb`, `ppt/media/imageN.png`); the camera through
  `threeCameraToAm3d` (the orbit's eye, target and +Y up); the model's transform empty (the
  GLB as it is), or `pptx.transform` for an imported one; **window viewport**
  (`am3d:winViewport`, so the frame shows what the camera shows); the ambient light and the
  three point lights of Microsoft's SDK sample as the lighting; `am3d:raster` named
  `GladOffice` 1.0. **[unverified]** ([pptx-3d.md](pptx-3d.md)): the viewport mode, the
  lights and whether PowerPoint redraws a raster another renderer drew. A model without a
  poster is written with a transparent 1 × 1 PNG and named in the export's notice.
- **PowerPoint import:** a `model3d` block becomes this element instead of its fallback
  picture: the GLB part as `src`, the fallback picture as `poster` with `posterOf` set to the
  element's key (it stands until the camera or the aspect changes), the camera mapped back
  with `am3dCameraToThree` (an orthographic camera becomes a 45° one at the distance that
  shows the same height; an up vector other than +Y is lost), `am3dModelMatrix` of the
  transform as `matrix`, the bounds of the GLB through `matrix`, and the block's other parts
  (camera, orbit, transform, viewport, lights, raster, `descr`, extensions) in `pptx`.
  Export writes them back, and the am3d camera as it came while the orbit is the one read.
  A block whose GLB part is missing stays its fallback picture.
- **Saving onto the original:** an unchanged or only moved, resized or turned 3D model keeps
  its block (as before, [pptx-3d.md](pptx-3d.md)); a turned camera, a new poster or a new
  model rewrites the block through the export's writer, so other edits no longer lose the
  model.

## Live 3D on exported websites

**Interactive on the web** (the 3D model toolbar's **On the web** menu, a checkbox; off by
default) makes the element turn in the exported website; **Turn by itself** (a second
checkbox, shown when the first is on; off by default) adds a slow auto-rotation. Both are
saved in `.glad` (`interactive`, `autoRotate`; a value that is not `true` is dropped).

- **Where.** The website folder (the zip of a website, an app, or a design or deck
  exported as a folder), a single HTML file and Present (owner decision, 2026-11-27): a
  self-contained page carries the viewer inline and the GLB as a
  `data:model/gltf-binary;base64,` URL, which the viewer reads in memory (`glbBytes`, as the
  model fly-through reads its own), so Present's frame, which connects to nothing, turns it too.
- **Markup.** The element's box (`.artboard-model3d`) keeps its poster `<img>` and gets
  `data-model3d-src` (the GLB file), `data-model3d-view` (JSON: `camera`, `radius` of the
  bounds, `matrix` when there is one, `autoRotate` when on), `tabindex="0"`,
  `role="application"`, `aria-roledescription` "3D model" and `aria-label` (the
  element's name, else "3D model", in the document's language), and `position:relative`.
  The page's head gets one `<script type="module" src="js/model-viewer.js">`.
- **Files.** In a folder the GLB is its own file of the site, `assets/model-<n>.glb` (one
  file per distinct model), never a data URL; `js/model-viewer.js` is one file, shared by every page.
- **Compressed models are poster only.** A GLB whose glTF lists Draco
  (`KHR_draco_mesh_compression`), meshopt (`EXT_meshopt_compression`,
  `KHR_meshopt_compression`) or KTX2 (`KHR_texture_basisu`) in `extensionsUsed` or
  `extensionsRequired` exports as its poster only: the site does not carry the decoders.
  The site's `README.md` says so under "3D models", naming each such model.
- **The viewer** (`packages/artboard/src/model3d/site/viewer.ts`, our own module on
  three.js: `WebGLRenderer`, `GLTFLoader`, no `OrbitControls`; the orbit is
  `site/orbit.ts`, pure and unit-tested). On load it finds every `[data-model3d-src]` and
  watches it with an `IntersectionObserver`: the GLB is fetched (a data URL read) and WebGL made only when the
  box comes within 200 px of the window, and it draws only while visible (off screen it
  stops its frame loop). It draws the model on a transparent `<canvas>` that fills the box
  (`position:absolute; inset:0; width:100%; height:100%`), from the element's camera, with
  the editor's neutral rig, Neutral tone mapping and sRGB; the poster stays under it until
  the first frame is drawn. A `ResizeObserver` only matches the canvas's drawing size to
  the box the CSS lays out: no JavaScript layout or scaling. Input: drag (mouse, pen, one
  finger) turns the model with damping; a pinch, or a Ctrl/⌘ wheel (a trackpad pinch), moves
  nearer or farther within limits (nearest: the start distance × 0.35 but not inside the
  bounding sphere × 1.1, never farther in than the start; farthest: the start × 3); a plain
  wheel scrolls the page; when focused, the arrow keys turn it by 10°, + and − zoom, Home
  goes back to the start camera. `prefers-reduced-motion: reduce`: no damping glide and no
  auto-rotation. Without WebGL, or when the GLB cannot be fetched (a page opened from
  `file://`), the poster stays: the site is served over HTTP to turn its models.
- **No third-party request.** The viewer and the GLB are files of the site; it fetches
  nothing else.
- **How the script is made.** `site/asset.ts` imports the viewer as
  `./viewer.ts?worker&url`: Vite builds it with the worker pipeline (`worker.format: 'es'`)
  into one self-contained, tree-shaken ES module file with a content-hashed name under
  `assets/` (three.js inside; no dynamic import, so one chunk), served from our own origin
  and kept by the service worker like every built file. The exporter (`site/export.ts`,
  loaded only when a folder export has an interactive model) fetches that file and writes
  it as `js/model-viewer.js`. Budget: within 200 KiB Brotli (`tools/check-web-build.mjs`,
  `model3dViewerChecks`), and never in the initial shell or a first open. The CLI's HTML
  export fetches the same file from `dist/site-runtimes/viewer.js` (conversions.md, Headless
  exports), built by esbuild from the same entry.

## AI and outside agents

The design op catalog (`packages/artboard/src/agent/design-ops.ts`, group `elements`):

| Op                      | Fields                                                                                                                             | Does                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `addModel3d`            | `page`, `src` (a GLB data URL), `view?`, `id?`, `x?`, `y?`, `width?`, `height?`, `index?`                                          | adds a 3D model framed from `view` (default `threeQuarter`); the editor draws its poster                                                   |
| `setModel3dCamera`      | `id`, `view?` (`reset`, `front`, `left`, `top`, `threeQuarter`), `azimuth?`, `elevation?`, `distance?`, `fov?`, `target?`, `turn?` | sets the camera: a view frames the model, the numbers then change it; `turn` (degrees a second, 0 clears it) turns it in a video           |
| `setModel3dInteractive` | `id`, `interactive`, `autoRotate?`                                                                                                 | Interactive on the web and Turn by itself (Live 3D on exported websites); `interactive: false` clears both, `autoRotate` left out keeps it |

`design read` shows a 3D model's `src` as its size (`model/gltf-binary data URL (… KB)`) and
its `camera`. The guide's element field list says a 3D model takes the common fields only;
its camera has its own op, and `setModel3dInteractive` makes it turn in the exported website.

## Strings

English in `packages/artboard/src/i18n/en.ts`; the other dictionaries carry the English
text until the translators run (`tools/i18n-untranslated.mjs` lists them), as for every new
key on `beta`: `3D models`, `3D model`, `Insert 3D model`, `Turn`, `View`, `Reset view`,
`Front`, `Left`, `Top`, `Three-quarter`, `Replace model`, `Edit in 3D editor`, `Done`, `On the web` (`On the web|3D model`),
`Interactive on the web`, `Turn by itself`, `From the model library`. The shell
(`apps/web/src/i18n`): `linkedModelUpdated`, `linkedModelGone`.

## Budgets

`tools/check-web-build.mjs` (`model3dLazyErrors`): no module of three.js, of
`packages/scene3d-core/src/`, of `apps/scene3d/src/` and `packages/model-library/` (the
library browser and its catalogue), of `packages/artboard/src/model3d/{draw,live,insert,linked}.ts`,
of `packages/artboard/src/model3d/site/` or of the 3D model fly-through
(`packages/artboard/src/fly-through/model/`) in the initial shell or in the first open of
`design` or `slides`. `feature3dOffErrors`: a build with 3D off holds no module of
`apps/scene3d/src/` but the library browser (`library/{pick,browser,files,place,strings.en}.ts`,
`LibraryBrowser.svelte`) and the 3D editor's strings it loads (`i18n.ts`, `locales/`). `model3dViewerChecks`: the website viewer is a worker-pipeline chunk
of its own (never a page chunk), within 200 KiB Brotli, holding one three.js (a second
copy's objects are refused by the first's scene).

## Acceptance

Unit (`packages/artboard/src/model3d/*.test.ts`):

- `an orbit camera puts the eye on its sphere and frames the bounds from each view`
- `glbBounds reads the model's box through its node transforms`
- `a new 3D model element is framed from three-quarter with a fresh poster key`
- `a camera change or a resize makes the poster stale; a move does not`
- `the poster is drawn once per model and view with the injected drawing function`
- `a stale poster is replaced without an undo step`
- `orbit mode changes the camera in one undo step`
- `a 3D model saves to .glad and opens with its model, camera, bounds and poster`
- `a 3D clip's turn is saved in .glad, cut to ±360, and dropped when it is 0 or not a number`
- `the .glad reader refuses a 3D model whose src is not a GLB and cleans its other fields`
- `a 3D model from someone else’s document whose GLB names a picture, buffer or relative file outside the file is refused`; `… on an exported website adds no script, handler or markup from its name` (`packages/artboard/src/model3d/site/untrusted.test.ts`)
- `Model3dBody shows the poster, and a stand-in without one`
- `an inserted GLB naming an outside picture is written without it`
  (`packages/scene3d-core/tests/embed-file.test.ts`)
- `a poster and a clip read a KTX2 model with a renderer, and other models without one`
  (`packages/scene3d-core/tests/embed-ktx2-renderer.test.ts`)
- `the model3d modules are imported only on use` (no static import of three.js, core,
  `draw.ts`, `live.ts`, `insert.ts` or `linked.ts` from the editor's eager modules)

Linked tab (`packages/artboard/src/model3d/linked.test.ts`):

- `Edit in 3D editor opens the GLB in a linked tab whose Save puts the new GLB back in one undo step`
- `a linked 3D model that is gone answers gone, and a file that is not a GLB changes nothing`

Model library (`packages/artboard/src/model3d/library.test.ts`):

- `From the model library shows only with the host picker and inserts the model it picks`
- `closing the model library inserts nothing`
- `From the model library opens the shared browser and inserts the picked model`
- `the Model library and its close button fit the window in Website and Slides`
  (`e2e/web/slides-model3d.spec.ts`)

Shell (`apps/web/tests/linked-tabs.test.ts`):

- `a linked 3D model opens in the 3D editor, not the viewer, and its notices name the 3D model`

Live 3D on exported websites (`packages/artboard/src/model3d/site/site.test.ts`):

- `an interactive 3D model exports its GLB file, the viewer script and the viewer's markup over the poster`
- `convert glad→html writes an interactive 3D model's viewer as the real script` (`packages/cli/tests/design-site-runtimes.test.ts`)
- `a 3D model that is not interactive exports as its poster only`
- `a compressed model exports as its poster only and the README says so`
- `the single HTML file and Present turn the model, its GLB in the page`
- `the orbit turns by drag, glides with damping, zooms within its limits and answers the keys`
- `reduced motion stops the glide and the auto-rotation`
- `Interactive on the web and Turn by itself are saved in .glad; other values are dropped`

Ops (`packages/artboard/src/agent/model3d-ops.test.ts`):

- `addModel3d adds a framed 3D model and undoes with the batch`
- `setModel3dCamera sets a view and numbers and marks the poster stale`
- `addModel3d refuses a src that is not a GLB`
- `setModel3dInteractive turns Interactive on the web and Turn by itself on and off`
- `setModel3dCamera sets and clears a 3D clip's turn`

PowerPoint (`packages/pptx-artboard/tests/model3d-element.test.ts`):

- `a 3D model element exports as am3d:model3d with its poster as the fallback picture`
- `a pptx 3D model imports as a 3D model element with its GLB, camera and poster`
- `an exported 3D model imports back with the same camera`
- `an imported 3D model with a turned camera saves its block again with the new camera`
- `an imported 3D model exports its PowerPoint parts back`
- `a model without a poster is written with a transparent 1 × 1 PNG and named in the notice`
- `a deleted imported 3D model takes its GLB, picture and relationships out of the saved deck`
- `an imported 3D model given a new model and poster saves them onto the original`

Without the 3D switch (`packages/artboard/src/fly-through/model/switch.test.ts`):
`the 3D model element and the 3D model fly-through are offered in Slides with FEATURE_3D off`,
`the 3D editor and Edit in 3D editor stay behind FEATURE_3D`.

Budgets (`tools/tests/check-web-build-lazy.test.mjs`): `three.js and the 3D model element's
lazy parts stay out of Design's and Slides' first open`, `the website model viewer is its
own chunk within 200 KiB Brotli`.

E2E (`e2e/web/slides-model3d.spec.ts`, run by the lead): `a GLB inserted on a slide turns,
exports to pptx and opens again as a 3D model`.
