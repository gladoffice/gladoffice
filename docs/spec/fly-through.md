<!-- SPDX-License-Identifier: Apache-2.0 -->

# The fly-through

Owner approval, 2026-11-25 (Alpha): a scene behind a whole deck, or behind a whole website
page, in which every slide (or section) is a **camera stop**. Going to the next slide moves
the camera from one stop to the next; scrolling a website moves it continuously. The slide's
own elements stay ordinary elements, edited as today. Six kinds:

| Kind     | Name in the UI | The scene                                                                                       | The move between stops                                                     |
| -------- | -------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `strip`  | Platformer     | a long side-scrolling world with parallax layers, tiles and props from the SVG asset library    | the camera scrolls sideways; a hero walks and jumps over what lies between |
| `model`  | 3D model       | one decorative 3D model (glTF) on every stop, posed per stop                                    | the pose interpolates: straight, spin 360, bounce, burst and reassemble    |
| `road`   | Depth road     | a road receding into the distance, drawn with the light field; slides stand on it as billboards | the camera flies forward along the road to the next billboard              |
| `space`  | 3D space       | slides as boards anywhere in a 3D world, with 3D objects, an environment, a globe, Moon and Sun | the camera flies a smooth path to the next stop's view (section 9)         |
| `canvas` | 2D canvas      | a big plane with every slide a board anywhere on it, and decorations between them (section 10)  | the camera pans, zooms and turns to frame the next board                   |
| `fixed`  | Fixed camera   | one scene of shared objects in a locked frame, each object with a state per stop (section 13)   | the camera stands; the objects tween as Morph tweens them                  |

Code: `packages/artboard/src/fly-through/` (the engine, framework-free), `fly-through/<kind>/` (each kind),
`components/fly-through/` (the Fly-through mode UI). The types are in `packages/artboard/src/types-fly-through.ts`.
The video preview's stage (`video/stage-*.ts`, `components/video/PreviewStage.svelte`) and
the show's `components/show/stage.ts` are unrelated and keep their names.

### The names

Owner decision, 2026-11-26 (before Alpha): the feature is the **fly-through** everywhere, in
the interface (Fly-through; each language's word in docs/spec/i18n.md), the file, the ops and the code.
It was called the continuous stage until 2026-11-28; formats need no compatibility before
Alpha, so nothing reads the old names:

- the `.glad` and template field is `flyThrough` (a deck's or a video's document, a website
  page), formerly `stage`; the kinds keep their ids;
- the ops are `setFlyThrough`, `setFlyThroughStop`, `addFlyThroughItem`, `setFlyThroughItem`
  and `removeFlyThroughItem` (formerly `setStage`, `setStageStop`, `addStageItem`, …);
- the code is under `fly-through/` and `components/fly-through/`, the types in
  `types-fly-through*.ts`, the website runtimes `js/fly-through-<kind>.js`, the attributes and
  classes `data-fly-through-*` and `fly-through-*`.

The `model` kind is named **3D model** in the interface, the guides and these docs, not "3D
object" (owner decision, 2026-12-16; the glossary in docs/spec/i18n.md); its id, the ops and
the files are unchanged. "3D objects" in the 3D space kind (9) are that kind's generic objects.

## 1. The model

```ts
type FlyThroughKind = 'strip' | 'model' | 'road' | 'space' | 'canvas' | 'fixed' // space: 9; canvas: 10; fixed: 13

interface FlyThroughStop {
  gap?: number // world distance from the previous stop (strip: px, road: units); absent: the kind's default
  duration?: number // ms of the move that arrives at this stop, 300–6000; absent: the kind's default
  ease?: string // an easing id of the motion engine (`easing()`); absent: the kind's default
  motion?: 'straight' | 'spin' | 'bounce' | 'burst' // model: how the pose travels here; absent: straight
  pose?: ModelPose // model: the object's pose at this stop; absent: the previous stop's
  poster?: string // model: a PNG data URL of the object at this pose (as a 3D model's poster)
  posterOf?: string // model: the pose key the poster was drawn for; another key: stale
  bend?: number // road: the billboard's sideways place, -1 … 1 of the road's half width; absent 0
  rise?: number // road: the billboard's height above the course's start, units, -3000 … 3000; absent 0
  camera?: true // a camera stop: a framing with no board of its own (11.2)
  reveal?: true // zoom reveal: the stop's content fades in as the camera arrives (11.3)
}

interface FlyThroughBase {
  kind: FlyThroughKind
  stops?: Record<string, FlyThroughStop> // by stop id; ids that are no longer stops are dropped on save
  seed?: number // for anything seeded (scattered props, dust); absent: the document's motion seed
  layers?: FlyThroughBackLayer[] // the background layers, back to front, at most 12 (section 12)
  assets?: Record<string, string> // library asset id → its SVG, every asset the fly-through draws (self-contained)
  slides?: string // where the slides are: 'scene' (absent), 'canvas' or 'flat' (section 14)
}

interface StripFlyThrough extends FlyThroughBase {
  kind: 'strip'
  theme: string // a terrain theme (`fly-through/strip/themes.ts`): its ground, pieces, lane props and heroes
  ground?: number // the ground line, a share of the frame's height from the top, 0.5–0.95; absent 0.84
  scale?: number // page px per art pixel of pixel assets, a whole number 2–8; absent 4
  hero?: StripHero | null // a rigged character; absent: the theme's; null: none
  items?: StripItem[] // at most 400
}

interface StripHero {
  asset: string // an id in `assets`: a humanoid-v1 character (or a pixel one with frame clips)
  height?: number // px on the frame; absent 22 % of the frame's height
  /**
   * humanoid-v1: the bone matrices (`[a, b, c, d, e, f]` per bone) of each frame the hero
   * plays, sampled from the rig's `walk` and `jump` motions when the hero is chosen:
   * `walk-0` … `walk-7`, `jump-crouch`, `jump-up`, `jump-down`, `land`, `idle`
   */
  frames?: Record<string, Record<string, number[]>>
}

interface StripItem {
  id: string
  stop: string // the stop it belongs to: it moves with that stop when slides are reordered
  dx: number // px from that stop's frame's left edge to the item's left edge (may be negative or past the frame)
  role: 'coin' | 'block' | 'hazard' | 'step' | 'gap' | 'prop'
  asset?: string // an id in `assets`; absent: the theme's piece for the role
  w?: number // px; absent: the asset's size at `scale`
  h?: number
  y?: number // px above the ground line (coins, floating blocks); absent 0
  layer?: 'far' | 'mid' | 'near' | 'front' // props only; absent 'near'
}

interface ModelFlyThrough extends FlyThroughBase {
  kind: 'model'
  src: string // the GLB, `data:model/gltf-binary;base64,…` (as a 3D model element's)
  bounds: { center: [number, number, number]; radius: number } // read with glbBounds
  name?: string
}

interface ModelPose {
  x: number // the centre of the object's bounding sphere on the frame, px
  y: number
  size: number // the sphere's diameter on the frame, px
  rx: number // degrees, applied X then Y then Z, about the sphere's centre
  ry: number
  rz: number
}

interface RoadFlyThrough extends FlyThroughBase {
  kind: 'road'
  theme: string // a road theme (`fly-through/road/themes.ts`): the light field of the scenery, colours, fog
  field?: LightField // replaces the theme's field (docs/spec/video.md, 14); its camera is the road's
  width?: number // the road's half width in units; absent: the frame's width
  foreground?: 'skis' | 'car' | null // the landscape's first-person view; absent: the theme's; null: none
}

type FlyThrough =
  StripFlyThrough | ModelFlyThrough | RoadFlyThrough | CanvasFlyThrough | FixedFlyThrough // CanvasFlyThrough: 10.1; FixedFlyThrough: 13.1
```

- **Where it lives.** A deck's fly-through is `ArtboardDocument.flyThrough`, and so is a video's (owner
  decision, 2026-11-27, Alpha; 2.7). A website page's fly-through is `Page.flyThrough` (each page of a
  site scrolls on its own). Designs and apps have none in Alpha; the reader drops one there.
  One test says which documents hold their own fly-through: `docHoldsFlyThrough(doc)` (`fly-through/edit.ts`, a
  deck or a video); every host, reader, op and export asks it rather than naming the kinds.
- **Stops.** The host lists its stops in order: a deck its slides that are not hidden, by
  page id; a video its scenes that are not hidden, by page id; a website page its sections (`role: 'section'` groups, top to bottom), by element
  id. Everything about the move that **arrives** at a stop is that stop's (as a PowerPoint
  transition is the arriving slide's). A new slide or section is a stop at once, with the
  defaults: the fly-through extends by itself. A stop that leaves (a deleted slide) takes its
  `stops` entry and its strip items with it. Every copy that renews the ids (a new document
  from a template, a template taken whole into an open document, pages copied or inserted)
  keys the fly-through's stops and strip items by the new ids (`rekeyFlyThrough`). Acceptance
  (`utils/take-template.test.ts`): `taking a template keeps its fly-through on the copied
sections and slides` (owner report, 2026-11-27: a website's model never turned).
- **Defaults per kind:**

  | Kind    | `gap`       | `duration` | `ease`   |
  | ------- | ----------- | ---------- | -------- |
  | `strip` | frame width | 1600 ms    | `glide`  |
  | `model` | (unused)    | 1400 ms    | `settle` |
  | `road`  | 3000 units  | 1500 ms    | `glide`  |

- **The file** (`.glad` schema 6, minor 0; unreleased, so no migration). `flyThrough` is a core
  field of the open format (it is part of what the document shows, as `transition` and
  `camera` are), on `document.json` and on page files, never in `app`. The JSON Schema
  (`tools/gen-glad-schema.ts`, `glad-schema-values.ts`) describes it. The reader cleans it
  with `sanitizeFlyThrough` (`fly-through/sanitize.ts`): numbers are
  clamped into their ranges; a strip's `assets` keep only SVG markup that passes
  `safeFlyThroughSvg` (a string gate, so the CLI reads it too: no script, event handler, foreign
  content, `@import` or reference outside the asset but `#id` and picture data URLs), at most
  2 MB in all; a model's `src` follows the 3D model element's rules (a GLB data URL whose
  buffers and pictures are inside it); a road's `field` goes through `sanitizeField`; items
  over 400 and entries and items whose stop is not a slide of the deck (hidden ones included:
  a hidden slide keeps its entry for when it shows again) or a section of the page are dropped
  (`flyThroughStopIds`), on reading and on saving (`pruneFlyThrough`); a `poster` that is not a PNG,
  JPEG or WebP data URL is dropped. Templates: `tools/fly-through-check.ts` (run by `validate.mjs`)
  refuses a fly-through that `sanitizeFlyThrough` would change.
- **A kind or a strip item role this version does not know** (coordinator decision,
  2026-11-27: kinds will be added after Alpha, and an older app saving a newer file must not
  lose its fly-through). A fly-through whose `kind` is a name (docs/format/README.md, Names from a growing
  list) this version does not know is kept verbatim (in memory `unknownFlyThrough` beside
  `flyThrough`, written back as `flyThrough`); nothing draws it, so the slides or the page show
  without a fly-through, and no op edits it: `setFlyThrough` with `kind: null` removes it, any other
  `setFlyThrough` is refused until it is removed. A strip item whose `role` is a name this
  version does not know is kept verbatim in the same way (in memory the strip's
  `unknownItems`, written back after its `items`) and not drawn; the stop filter still
  applies to it. A malformed fly-through (no name for a kind) is dropped as before.
  - `an unknown fly-through kind is kept verbatim, written back and not drawn`
  - `setFlyThrough refuses to replace an unknown fly-through and removes it with kind null`
  - `an unknown strip item role is kept verbatim and written back`

## 2. The engine

Framework-free and Node-safe except where it says DOM. Every host (the editor, Present, the
presenter view, thumbnails, the exports, the website runtime) uses the same functions, so
the same driver value draws the same picture everywhere.

### 2.1 The driver

The camera is a function of one number, the **driver** `t`: a float stop position. `t = 2`
is the third stop at rest; `t = 2.5` is halfway along the move from the third stop to the
fourth, in **eased** progress.

- **Slides:** `t` is the slide index plus the transition's progress: going from stop `a` to
  stop `b` over `moveDuration(track, a, b)` ms, `t = a + (b − a) · ease(elapsed / duration)`
  (`moveT`). Going back plays the same move backwards (`t` falls). A jump of more than one
  stop (a slide number typed, Home, End, a link, a board clicked) is section 11.1.
- **Websites:** `t` is scroll progress over the page's sections (`scrollT`): with `top[i]`
  the scroll position at which section `i`'s top reaches the viewport's top (clamped to the
  page's scroll range), `t = i + (scroll − top[i]) / (top[i+1] − top[i])` between two
  sections, eased by the arriving stop's ease within the segment; before the first section
  0, past the last section's top the last index.
- **Nothing in the engine knows slides or sections:** it sees `FlyThroughStopRef[]` (an id per
  stop) and `t`.

```ts
// fly-through/track.ts
interface FlyThroughStopRef {
  id: string
}
interface TrackStop {
  id: string
  index: number
  at: number
  gap: number
  duration: number
  ease: string
  stop: FlyThroughStop
}
interface Track {
  kind: FlyThroughKind
  width: number
  height: number
  stops: TrackStop[]
  length: number
}
function flyThroughTrack(
  flyThrough: FlyThrough,
  refs: FlyThroughStopRef[],
  frame: { width: number; height: number },
): Track
// `at`: the stop's world position (strip: px along x; road: units along −z; model: the index)

// fly-through/driver.ts
function moveDuration(track: Track, from: number, to: number): number
function moveT(track: Track, from: number, to: number, elapsed: number): number // eased t
function scrollT(track: Track, scroll: number, tops: number[]): number
function worldAt(track: Track, t: number): number // the camera's world position at t (strip x, road z)
```

### 2.2 The render hook

A kind is a lazily loaded module with one interface. Hosts never import a kind directly:
`loadFlyThroughKind(kind)` (`fly-through/load.ts`) imports `fly-through/<kind>/index.ts` on first use.

```ts
// fly-through/kind.ts
interface FlyThroughFrame {
  width: number // the frame (slide or viewport) in CSS px
  height: number
  mode: 'edit' | 'show' | 'still' // edit: the canvas, locked; show: Present and exports that play; still: one picture
  reduced: boolean // prefers-reduced-motion: the layer draws stops only (a cut)
  light: boolean // phones and thumbnails: the light mode (2.6)
}

interface FlyThroughLayer {
  ready: Promise<void> // the assets the layer needs are loaded (a still waits for it)
  draw(t: number, moving?: boolean): void // moving: the driver is changing (the hero walks)
  resize(width: number, height: number): void
  update(flyThrough: FlyThrough, track: Track): void // the fly-through was edited
  destroy(): void
}

interface PlaneShot {
  index: number // a stop whose content shows at this t
  transform: string // CSS transform of that stop's content, relative to the frame
  opacity: number
  z: number // stacking order, larger in front
}

interface FlyThroughKindModule {
  mount(
    host: HTMLElement,
    flyThrough: FlyThrough,
    track: Track,
    frame: FlyThroughFrame,
  ): FlyThroughLayer
  /** a picture of the fly-through at t (thumbnails, PPTX, PDF, PNG, the website's stills), PNG data URL */
  still(
    flyThrough: FlyThrough,
    track: Track,
    t: number,
    size: { width: number; height: number },
    moving?: -1 | 1, // a frame inside a move, and its way (1 on, -1 back): the hero walks (3.1)
  ): Promise<string>
  /** Which stops' content shows at t and how in Slides (2.4) or on a website's boards (2.5). */
  planes(track: Track, t: number): PlaneShot[]
}
```

- `mount` puts the layer's own DOM (SVG, canvas, `<img>`) into `host`, filling it,
  `pointer-events: none`. The host sizes `host` to the frame and stacks it (2.3).
- The layer draws only on `draw`; it runs no clock of its own, except a model layer's
  WebGL frame for the current `t` and a hero's idle breathing in `show` mode, both paused when
  the page is hidden.
- `still` never needs the editor: it runs in the exports, the thumbnail renderer and the
  website export (a strip's still is SVG made without a canvas, so the CLI can make it too).
  Stills are cached by the fly-through's content hash, `t` and size for the session.

### 2.3 Layers in a frame

From back to front: the page's `background` fill (the fly-through's sky shows through a
transparent or absent background; a template's slides with a fly-through have no fill), the
page's `backgroundImage`, **the fly-through layer**, the slide's elements, grain. In
`PageRenderer.svelte` the fly-through layer is a `FlyThroughBackdrop` (loaded with `import()` only when
the document has a fly-through) between `BackgroundImageLayer` and the elements. It takes a
`FlyThroughShot` prop (`fly-through/shot.ts`: `{ flyThrough, stops, t, mode, light?, frame?, still? }`; the
backdrop makes the track from the stops, so hosts load nothing of the engine) that the host
passes, `pageShot(doc, page, mode)` for a page at rest; without one nothing of the fly-through
loads. A shot whose `still` is made beforehand (`withStill`, `fly-through/still.ts`: the exports,
print) draws as a plain `<img>` at once, without the backdrop. A website page's frame is the
viewport (the document's size) at the top of the page.

- **Page mode (the canvas):** the current slide's stop at rest, `mode: 'edit'`, locked: it
  takes no pointer events and cannot be selected (except the model kind's object, 4.2).
- **Thumbnails** (the rail, the sorter, the gallery, Home): `mode: 'still'`, light; each
  thumbnail shows its own stop.
- **Present, the presenter view's current slide, the audience window:** `mode: 'show'`
  (2.4). The next-slide preview is a still.

### 2.4 Playing a move (Slides)

When a deck has a fly-through, the fly-through's move **is** the slide transition: a slide's own
`transition` is not played (it is kept, and comes back when the fly-through is removed), and the
Animate panel says "The fly-through moves between slides" instead of the transition picker.

`playFlyThroughMove(view, from, to)` (`fly-through/play.ts`, DOM) runs one `requestAnimationFrame`
loop: each frame it computes `t = moveT(...)`, calls `layer.draw(t, true)` and lays out the
stops' contents by `planes(track, t)`: the host renders the page of every `PlaneShot`
(`PageRenderer`, as Morph renders the old slide) in a frame-sized box with its `transform`,
`opacity` and `z`. When the move ends it draws `t = to`, unmounts the other planes and the
arriving slide's builds start (automatic steps, then clicks), as after a transition.

| Kind    | `planes` at t between stops a and b                                                                                                                                                                                                                                                        |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `strip` | each slide's content is fixed to its stop in the world: `translateX(at[i] − worldAt(t))`, opacity 1; the slides in view (a and b)                                                                                                                                                          |
| `model` | the leaving slide fades out over the first 40 % of the move, the arriving one fades in over the last 40 % (no translation)                                                                                                                                                                 |
| `road`  | billboards in perspective: a frame-sized box with `perspective: D` (`D = height / (2 · tan(fov / 2))`, fov 42°) holds stop i at `translate3d(x_i − camX, 0, −(at[i] − camZ))`; up to three stops ahead, each fading with its distance; a passed one fades out before the camera reaches it |

- **Present and the audience window** play the move; the presenter view's current slide
  plays it in step with the audience window, from the same key or click (as transitions do
  today). Going back plays the move backwards; the arriving slide shows finished.
- **Reduced motion** (the reader's setting, or Motion set to Reduced in the show): a cut,
  `t` goes straight to `to`; the hero stands.
- **Preview transition** (Fly-through mode's button, and the Animate panel's Preview on a deck
  with a fly-through): plays the move from the current slide to the next on the canvas, in place of
  the editing view, then gives the canvas back at the current slide (Escape stops it).

### 2.5 Websites

A website page with a fly-through shows the fly-through as a fixed backdrop behind its sections (a
`position: sticky` box the size of the viewport at the top of the page, the page's content
over it). Normally the sections scroll in flow and only the camera follows the scroll. On a road
or in a 3D space the sections are the scene's boards; with a foreground 2D canvas they follow
its boards instead (14.5).

- **A road website or a space website in the scene uses its sections as boards** (owner reports,
  2026-11-29 and 2026-11-30: the sections slid up in 2D as the camera flew on; they should fly
  as the slides of a deck do). The road and both space runtimes carry
  `fly-through/site/boards.ts`; other runtimes do not. With `slides` absent or read as
  `'scene'`, the runtime lays out the sections by `planes(track, t)` as an exported deck lays
  out its slides (2.4). A section in those planes is held in the viewport (its scroll undone
  by a translation), with its plane's transform about the viewport's middle, its opacity and
  stacking order. The backdrop and the sections use the same `t` and viewport dimensions.
  A section not in the planes is hidden (`visibility: hidden`); the page keeps its length,
  anchors and scroll. At rest the current section occupies its plane. In a space, other
  sections shown at rest or during a move follow its `show` mode and visibility rules (9.3):
  with `'all'` every visible board has its own depth and stacking order, while with `'fade'`
  the leaving section fades in the first 40% of a move and the arriving one in the last 40%.
  A section taller than the viewport (for example, a phone's reflowed section) rests while
  its extra height scrolls past in flow; the move plays over the scroll left before the next
  section's top (`restEnds`, `fly-through/site/boards.ts`, and `scrollT`'s rest ends).
  The canvas and the DOM boards share the viewport on a phone just as on wider screens; on a
  page scaled down to that width, the board transform is wrapped in the page's scale. With
  reduced motion, no JavaScript, or stills, the sections stay in flow. With `slides: 'flat'`
  they stay in flow under the moving scenery (14.4; Brakefield Push House). With
  `slides: 'canvas'` they ride the foreground canvas's boards instead (14.5). Acceptance:
  `a road website lays its sections out by the planes, held in the viewport, and hides the others`,
  `a space website lays its sections out by the planes, held in the viewport, and hides the others`,
  `a space with show 'all' holds every visible section at its own plane`,
  `a tall section on a phone rests before its space camera and board move together`, and
  `a reduced-motion space website leaves all sections in flow and uses stills`
  (`fly-through/site/runtime.test.ts`);
  `a section taller than the viewport rests while it scrolls, then the move plays before the next top`,
  `a board is held in the viewport about its middle, in the page's own scale`, and
  `a tall portrait space board rests in the viewport in the page's own scale`
  (`fly-through/site/boards.test.ts`); `scrollT rests at a stop until its rest ends`
  (`fly-through/driver.test.ts`).

- **The scroll runtime** (`fly-through/site/runtime.ts`, our own, no third-party code): reads the
  sections' tops at load and on resize (`ResizeObserver`), maps the scroll to `t` with
  `scrollT` once per frame on scroll (a passive listener and one `requestAnimationFrame`),
  and calls `layer.draw(t, moving)`, `moving` while the scroll changed in the last 150 ms.
  Where the browser has CSS scroll-driven animations (`CSS.supports('animation-timeline:
scroll()')`), the parts that are linear in the world position (a strip's parallax layers
  and ground) are CSS animations on a `scroll(root block)` timeline with a keyframe at each
  section's offset (its top over the page's scroll range, the layer where the camera rests on
  that stop, the arriving stop's ease as the keyframe's timing function), computed at load
  and on resize (`fly-through/site/scroll-css.ts`, the runtime's `ScrollLinked` hook), so they move
  on the compositor; the animation wins over the transform the layer's own draw writes, and
  the runtime draws the rest (the hero, coins, the model, the light field). The light mode's
  far layer stands, as the layer draws it. Without scroll timelines the runtime moves every
  layer. Without JavaScript the backdrop is each section's still (below).
  Acceptance (`fly-through/site/scroll-css.test.ts`):
  `a strip's parallax layers and ground follow the scroll by CSS where the browser has scroll timelines`.
- **Reduced motion:** no runtime drawing: the backdrop shows the still of the section in
  view, switched as each section's top passes the middle of the viewport (a plain cut).
- **Phones** (a viewport 640 px wide or narrower, or `pointer: coarse` and no hover): the
  light mode (2.6). A kind marked `stillsOnPhone` (the model; owner decision, 2026-11-27)
  makes no live layer below the site's phone breakpoint (`max-width: 639.98px`): the backdrop
  shows each section's still, cover-fitted and never stretched, cut as reduced motion cuts
  them; crossing the breakpoint on resize switches between the two.
- **Breakpoints:** the fly-through is the viewport's size at each of the site's breakpoints
  (desktop, tablet, phone; docs/spec/auto-layout.md); a strip keeps its ground line as a share
  of the height, a road and a model scale by the viewport's height. A model is drawn in the
  website's design frame placed where the page puts its content (`designPlace`,
  `fly-through/model/pose.ts`, the one placement the editor's design frame, Present and the export
  share): a page laid out by CSS keeps it at most its design width and centres it, a scaled
  page scales it to the viewport's width, both from the viewport's top; the layer's box is
  that frame, so the object is the editor's picture of the stop, scaled (owner report,
  2026-11-27: the chair beside its floor, squashed or off-screen). Acceptance: `places a
website's design frame as its page places its content` (`fly-through/model/pose.test.ts`), `a
phone shows the sections' stills and makes no live layer; wider, the live layer in the
design's space` (`fly-through/site/runtime.test.ts`), Chromium `a presented model fly-through draws
each stop as the editor's fly-through view does` (`e2e/web/web-present.spec.ts`).
- **The last sections** (owner report, 2026-11-27: the chair shrank at once at the very end):
  a section whose top lies below the end of the page's scroll cannot be scrolled to; the
  stops of those sections are spread evenly between the last top the page reaches and the
  end of the scroll (`spreadTops`), so their moves play over the last screen. Acceptance:
  `the last sections' stops, below the end of the scroll, are reached over the page's last
screen` (`fly-through/site/runtime.test.ts`).
- **Editor (Website & App):** Fly-through mode with the page's sections as the stops (4.5).

### 2.6 The light mode

Thumbnails, phones and the website on a coarse pointer: a strip drops its far layer's
parallax (it stands still) and draws the hero at 12 frames a second; a road draws its light
field with a third of the strands and specks and no bloom, and no billboard past the next
one; a model draws at device pixel ratio 1 and plays `burst` as `straight`.

- **Stills on phones** (coordinator, 2026-11-27; the website rule of 2.5 for every host): a
  kind marked `stillsOnPhone` (the model) mounts no live layer in `FlyThroughBackdrop` when the
  shot is in the light mode or the window is phone-width (`PHONE_QUERY`, `fly-through/kind.ts`,
  `max-width: 639.98px`, the website runtime's breakpoint): the backdrop draws the kind's
  still at the nearest stop (`Math.round(t)`) instead, so a move is a cut, as reduced motion
  cuts it. That covers the editor's canvas, Present (its moves cut: no live layer to move)
  and a video's preview and Play full screen alike. Acceptance
  (`components/canvas/FlyThroughBackdrop-phone.test.ts`): `a model fly-through on a phone draws the still and
mounts no layer in a deck`, `a model fly-through on a phone draws the still and mounts no layer in
the video preview`.

### 2.7 Videos

Owner decision, 2026-11-27 (Alpha): the fly-through works in the Video editor
(docs/spec/video.md). A video's fly-through is its document's (`ArtboardDocument.flyThrough`), its stops
are its scenes in order, and everything below reuses the deck's parts: no kind, layer or
driver of its own.

- **The driver from the timeline.** Each scene is a camera stop. The move between two scenes
  is the arriving scene's transition: it starts with the scene, lasts the arriving stop's
  `duration` (at most the scene's length; a shorter scene plays it faster, as on a deck in
  the video export, 5) and is eased as the stop says. While a scene plays on after its move,
  the camera rests at its stop (no kind drifts). So at `T` ms on the video's clock `t` is the
  scene's stop at rest, and within a move `t = moveT(track, from, to, u · full)` with `u` the
  share of the move played (`flyThroughDrive(flyThrough, stops, videoAt(plan, T))`,
  `export/video/fly-through-frames.ts`): the one function the export's frames and the editor's
  preview read, so they agree frame for frame.
  The scene's own `transition` is kept but not played (as a deck's slide's), the Animate
  panel says "The fly-through moves between scenes" in place of the transition picker, and the
  timeline's scene strip draws no transition wedge on a video with a fly-through.
- **The preview and Play full screen** (video.md, 3; Play full screen is a video's Present)
  draw the fly-through as the export does: at rest the scene's fill, the fly-through's live layer at its
  stop (`FlyThroughBackdrop`, `mode: 'show'`, the layer Present mounts), then the scene; in a move
  both scenes' fills (the arriving one fading in by the move's progress), the layer at `t`
  drawn as moving (the hero walks), and the two scenes laid out by the kind's `planes(track,
t)` as the export's 2-D matrices (`planeMatrix`), nearer in front, each scene's revealing
  elements at zoom reveal's share for its stop at `t` (11.3, `revealAt`), as the export draws them. Paused, the frame at the
  playhead; playing, the same as the playhead runs.
- **Reduced motion** (the system setting): a cut, as in Present (2.4): from the move's first
  moment the fly-through stands at the arriving stop and only the arriving scene shows. The export
  always plays the move.
- **Phones:** the preview's layer draws in the light mode (2.6) on a phone-width window; a
  kind that shows stills on phones (`stillsOnPhone`, 2.6) draws its stills there instead.
- **Editing:** Page mode and Fly-through mode as on a deck (4.1): the Fly-through toggle in the status
  bar, the kind chooser, the kinds' panels, the ribbon (under the timeline, above the pages
  bar; the timeline keeps its place), the transition chips and Preview transition. The words
  follow Video's rule (video.md, 2, Words): "Pose on this scene", "Move to this scene", "Drag
  a piece onto the scene to place it."
- **Thumbnails:** the scene strip, the pages bar and the gallery draw each scene's stop as a
  still (2.3).
- **Exports:** MP4, WebM, GIF, APNG and animated WebP play the moves frame by frame (5, Video
  export): inside a move the fly-through is drawn moving the way the move goes (a strip's hero
  walks and jumps as in the show; at rest it stands), and at rest the boards in view show
  their scenes as the stills draw them (11.4, 11.5); PNG, JPEG, PDF and SVG draw each scene's
  stop as a still behind it; the HTML export
  writes a video's scenes as pages (video.md, 2), each with its stop's still behind it.
- **Templates:** a video template carries its fly-through at the top level as a deck's does; making
  a document from it copies the fly-through (4.1, Templates).
- **AI, the CLI and MCP:** the fly-through ops (6) take a video; a stop is a scene's page id.
- **Other kinds:** the video side knows no kind. A kind works in videos once it gives
  `mount`, `still` and `planes` (2.2), its planes' transforms use the CSS functions
  `planeMatrix` reads (`translate`, `translate3d`, `translateX/Y/Z`, `scale`, `rotate`,
  `rotateX/Y/Z`), and a kind laid out in perspective names it where the road's is
  (`perspectiveOf`, `fly-through-frames.ts`).
- Acceptance: `a video's fly-through is its document's and its scenes are the stops`
  (`fly-through/edit.test.ts`), `the reader keeps a video's fly-through and drops a design's`
  (`fly-through/glad.test.ts`), `the video driver rests at each scene's stop and eases through the
move a scene enters with`, `a video with a fly-through exports frames whose scene changes show the
move`, `a move's frames draw the fly-through moving the way the move goes, a rest frame standing`
  (`export/video/fly-through.test.ts`), `a rest frame pictures the boards in view as the stills
do; a move frame does not`, `a move frame draws the still moving the way the move goes`
  (`export/video/fly-through-picture.test.ts`), `a strip's still in a move walks the hero; at rest it
stands` (`fly-through/strip/strip.test.ts`), `the preview draws the fly-through at the playhead's driver
and lays a move's scenes out by planes`, `the preview fades a moving scene's revealing elements by the camera, as the export does`, `reduced motion cuts a video's fly-through to the
arriving stop` (`components/video/PreviewStage-fly-through.test.ts`), `Fly-through is offered on a
video` (`components/fly-through/fly-through-mode.test.ts`), `fly-through ops accept a video`
  (`agent/fly-through-ops.test.ts`), `a video template keeps its fly-through`
  (`fly-through/glad.test.ts`), `a video's HTML export puts each scene's still behind it`
  (`fly-through/site/export.test.ts`), `a deck or a video template carries a fly-through at its top
level, a website on its pages` (`packages/templates/src/fly-through-validate.test.ts`).

## 3. The kinds

### 3.1 Platformer strip (`strip`)

- **World.** x in frame px; stop i's frame spans `[at[i], at[i] + width]`, `at[0] = 0`,
  `at[i] = at[i−1] + gap[i]`. The world runs from `−width` to `at[last] + 2 · width`, so
  nothing ends in view. The camera's frame at `t` starts at `worldAt(t)`.
- **Layers and parallax.** The scenery behind and in front of the lane is the fly-through's
  background layers (section 12): a layer at depth `d` moves at `d` of the camera, so the old
  fixed layers are depths: `sky` 0, `far` 0.15, `mid` 0.45, `near` 1, `front` 1.25. The
  **lane** stays the strip's own: `near` (1: the ground, the tiles, the items, the theme's
  lane pieces scattered on the ground, the hero) and the props an item puts in `far`, `mid` or
  `front` (`front` never over the middle half of the frame's height). Layers of depth 1 or
  less draw behind the lane, deeper ones in front of it; in a strip a layer aligned to the
  bottom stands on the ground line. A theme is a **preset** (12.4): choosing it fills the
  layers with its sky, backdrop, bands and scattered pieces, and replaces the layers there were.
- **Themes are matched sets** (coordinator, 2026-11-25): the hero and the world always share
  one style family; a vector hero never stands on pixel tiles. A theme is data
  (`fly-through/strip/themes.ts`): its style, its library asset ids per layer and role, the sky
  gradient and bands as a layer preset, its default hero and the heroes it allows (the hero
  picker offers only those).
  At least four in Alpha (each theme lists its heroes: all eleven pixel characters, or twelve
  `humanoid-v1` side views of its vector style, except a theme that restricts the motion):
  - **pixel** themes from the library's pixel platformer set (`tiles-pf-*`, `objects-pf-*`,
    `buildings-pf-backdrop-*`, palette `meadow-24`; docs/spec/svg-asset-library.md 15), with a
    pixel hero (`people-pf-*`, `rig: "frames"`, its own `walk`, `jump` and `idle` clips):
    `meadow` (day hills) and `cave` (dark rock, glowing pieces);
  - **vector** themes from library assets in one vector style with the hero's (nature,
    buildings and objects in `flat-cut`, or in `rounded-cartoon`), with a `humanoid-v1` hero of
    that style: `park` (flat-cut) and `toytown` (rounded-cartoon). Their ground is drawn as
    the theme's flat band and edge colours (no pixel tiles), their blocks, coins and props are
    that style's objects.
    ST1 adds Running track (`track`), Ski-jump hill (`ski-jump`), Winter forest (`snow-forest`), Alpine ridge (`alpine`) and Dirt track (`dirt-track`) in flat-cut; City street (`street`), Snowy town (`snow-town`) and Ski slope (`ski-slope`) in rounded-cartoon. Winter themes have near-white snow, cool blue shadows and appropriately dressed heroes. The edges of mirrored bands match and their bottom 12% is a solid colour.
    ST2 adds Swimming pool (`pool`) and Beach (`beach`) in rounded-cartoon, and Gymnasium (`gym`) in flat-cut. The pool looks along a lane from water level, with the hall's back wall, lane ropes, and the water surface instead of a tiled deck. Only its front-crawl swimmer is offered: the stroke plays over the walk cycle, with a translucent surface across the lower body. The gymnasium uses honey parquet and marked courts, not fitness machines or outdoor scenery. Beach pairs warm rippled sand with clear turquoise water, white surf and tide-pool gaps. Each theme has a matching hero and transparent-topped mirrored background strips. A template selects the matching theme, with at most two new templates per theme.
    **Open-water surf** (`surf-sea`) is rounded-cartoon: a rider balances on a board underfoot over an open-sea horizon, swells and breakers. The water surface, not a beach, is the track; a gap shows deep water.
    A theme may set `foreground?: StripBand`. Its repeated, mirrored asset is the last layer, at front depth, ahead of the lane and its hero. The top sits `lift + height` frame heights above the ground line; opacity may reveal the hero through the water. The surf crest just reaches the board, while the pool's water crosses the swimmer. A theme without this band omits the key and keeps its existing layers.
    A theme may set `swim: true`: its hero swims along the surface and never jumps, so it passes blocks, hazards and gaps (water there) on the ground line and the strip has no jump arcs; a step still raises the ground under it. The pool sets it; the surf rider still hops, as a board can.
    Choosing a theme copies the SVGs it draws into `assets`, so the file needs no library to
    open (and fills the layers and the hero, below); the theme picker, the kind chooser's
    Platformer (4.1) and `setFlyThrough` with a new strip theme (6) all choose it through one
    function (`chooseTheme`, `fly-through/strip/choose.ts`: the library read first, `readTheme`,
    then the synchronous `withTheme` the ops run), so a strip made by an agent is as complete
    as one made in the editor (video audit, 2026-11-29: CLI-made strips had no hero, lane
    pieces or props); choosing a pixel theme also sets `scale` to 6 when the fly-through has none, and items whose
    own asset is of another style fall back to the role's piece. Acceptance: `every theme's hero
and world assets share one style`, `the hero picker offers only the theme's style`,
    `setFlyThrough with a strip theme copies the theme's pieces, layers and hero as the theme picker
does` (`agent/fly-through-ops.test.ts`), `choosing Platformer sets the meadow theme with its
pieces, layers and hero` (`components/fly-through/fly-through-mode.test.ts`).
- **Ground.** At `ground` × height, tiled with the theme's ground top and fill pieces at
  `scale` (the top row's end pieces where the ground drops). A `step` raises the ground to `h`
  over `[x, x + w]`; a `gap` removes it over `[x, x + w]` (the hero jumps it; nothing falls)
  and shows the theme's pit colour. In a pixel theme steps and gaps snap to whole tiles
  (absent: a step 5 tiles wide and 2 high, a gap 3 wide; vector: 0.6 and 0.1, 0.36 of the
  height).
  A vector band may use `marks?: { at: number; width: number; color: string; dash?: [number, number] }[]`; offsets below the local ground top, stroke width and dash/gap lengths are shares of frame height. Draw each solid segment and step top without crossing gaps.
- **Items.** World x is `at[stop] + dx`; a prop in the far, mid or front layer stands at
  `at[stop] × factor + dx` in its layer, so at rest at its stop it is `dx` from the frame's left
  edge like any item. Pixel pieces are drawn at whole multiples of their
  grid (`image-rendering: pixelated`); every asset is drawn as an image (`<image>` in the
  layer's SVG, a data URL), never inlined as markup.
- **Coins** show until the hero passes their middle, then pop (scale 1 → 1.4, opacity 1 → 0
  over the next `0.3 × heroHeight` px of travel) and stay gone while the hero is past them; going
  back brings them back. All of it is a function of the hero's x: no state.
- **The hero** stands at the frame's middle (`worldAt(t) + width / 2`), feet on the ground
  under it, facing the way it walks. Its `height` defaults to 22 % of the frame's height; a
  pixel hero is drawn in the world's own pixels (its art height × `scale`, a set `height` rounded
  to whole multiples of that), so it never mixes pixel sizes with the tiles. It is an original rigged
  character of our SVG library in the theme's style: in a vector theme a `people-*` asset on the `humanoid-v1` rig (side view; about 155
  ship the walk poses). Choosing a hero samples the rig's `walk` motion (1000 ms, mirrored)
  into 8 frames and takes the rig's poses `jump-crouch`, `jump-up`, `jump-down` and `land`
  (the `jump` motion's keys at 300, 450, 650 and 1000 ms: crouch, push, flight, landing) and
  `idle` as five more, all as bone matrices (`hero.frames`, `fly-through/strip/hero.ts`, the
  same forward kinematics as `tools/svg-assets/lib/pose.mjs`, moved into a shared module
  rather than copied); the drawing makes one picture per frame from the asset's SVG with each
  bone group's matrix, cached, so neither the editor nor the runtime needs the rig library.
  Each frame stands its lowest foot on the asset's ground line (the arc, not the motion, lifts
  the hero).
  **The asset's own poses.** Every one of those poses is the rig's with the asset's `poses`
  entry of the same id laid over it, bone by bone (svg-asset-library.md, 6), the rest and jump
  poses as the walk's: an asset that lies its body down (a swimmer) or crouches on a board
  ships its own `idle` and jump poses, so a re-picked hero rests and jumps in its own attitude;
  an asset that ships none gets the rig's. A hero picked again samples its frames afresh from its
  asset, so no template needs its saved frames patched by hand.
  **Extra bones.** A bone the asset adds to the rig (an `x-` id) is carried by its parent, as the
  rig's bones are. One hung on the `root` (a board, a ball, a stroller) is not carried by the
  pose: it keeps the place the setup pose has it in once the lowest foot stands on the ground
  line, in every frame, so a board stays under the feet through a jump and never falls away
  from them. The rigs, their motions and the posing maths are one module,
  `@gladoffice/artboard/rig` (svg-asset-library.md, 6). In a pixel theme the hero is a pixel character
  (`people-pf-*`, `rig: "frames"`) that plays its own `walk`, `jump` and `idle` clips instead.
  Never a copy of a known game's character, item or level (the library's not-like rule).
- **Walk.** While the driver moves, the walk cycle's phase is the distance walked over the
  stride (`0.9 × heroHeight` a cycle), so the feet never slide, whatever the speed; at rest the
  hero stands (`idle`). A still stands too, unless its caller says the driver moves and which
  way (`still(…, moving)`, 2.2: the video export's and `render --transitions`' frames inside a
  move); then its hero walks and jumps as the live layer's.
- **Auto-jump** (`fly-through/strip/jump.ts`, pure). From the items, the hero's height `H` and the
  ground: every `block`, `hazard`, `gap`, `step` edge and `coin` within reach makes a jump
  arc over `[x0, x1]`, where `x0 = left − 0.6H`, `x1 = right + 0.6H` (a step up lands on
  the step at `left + 0.6H`; a step down takes off at its right edge and lands `0.9H` past
  it). The height along an arc is `base(x) + apex · 4s(1 − s)`, `s = (x − x0)/(x1 − x0)`,
  `base` the ground line eased between the two ends, and `apex` is the least that keeps the
  feet `0.25H` above every obstacle under it across its whole width (a step's edge, a gap's
  edges), at least `0.25H`; a coin's arc puts its middle at the hero's chest, `0.6H` above the
  feet. A coin is within reach when that needs the feet between `0.05H` and `1.6H` up (lower,
  the hero walks through it); a block or hazard more than `1.05H` above the ground is walked
  under. Arcs that overlap merge into one arc over both. The poses: `jump-crouch` over the
  first 8 % of an arc, `jump-up` while rising, `jump-down` while falling, `land` for `0.15H`
  after it, `idle` at rest. Nothing is keyed by hand: moving an item moves its jump.
- **Editor.** 4.3.

### 3.2 3D model across slides (`model`)

- **The object.** One GLB (our model library or the user's file, as Insert › 3D model takes
  them), drawn over the fly-through's frame behind the slide's elements, from a fixed camera
  (fov 30°, looking down −z). A pose puts the bounding sphere's centre at `(x, y)` on the
  frame with the diameter `size` (the object's depth follows from the size), turned by
  `rx, ry, rz`.
- **The pose in the scene** (`fly-through/model/pose.ts`, pure): the camera's eye is at the origin; the
  pose is the model's PowerPoint transform (`am3d:trans`: the sphere's centre to the origin,
  scaled to 1 m, turned X then Y then Z, moved to the depth where its outline is `size` wide),
  so the poster, the live view and the PowerPoint export read the same numbers.
- **Between stops** (`fly-through/model/motion.ts`, pure: `poseAt(track, t) → ModelPose & { burst, sx, sy }`,
  `sx`, `sy` the squash, 1 at rest):
  - `straight`: the position and size interpolate by the eased progress; the rotation by
    slerp of the two quaternions;
  - `spin`: as straight, plus one whole turn about the vertical axis;
  - `bounce`: as straight, the path arcing up by `0.35 × frame height` (`sin(πp)`), landing
    with a squash (scale y 0.9, x 1.05) over the last 12 %;
  - `burst`: the meshes fly apart from the centre in the first half (each mesh along its
    centre's direction, `1.5 × radius` at the peak, turning by a seeded amount) and come back
    together at the new pose in the second half (`burst` 0 → 1 → 0).
- **Drawing.** Every still (the canvas at rest, thumbnails, exports) is the stop's
  `poster`, drawn by scene3d-core's `renderPicture` at the pose, stored without an undo step
  and redrawn when stale (`posterOf` ≠ the pose key), exactly as a 3D model element's poster
  (docs/spec/scene3d-embed.md). The move plays live on one WebGL canvas
  (`fly-through/model/live.ts`, three.js through `@gladoffice/scene3d-core/embed`); once it draws,
  the poster under it is hidden by an inline `display: none`, which an exported page's
  `img{display:block}` cannot undo (owner report, 2026-11-27: two chairs; `a hidden poster
stays hidden under an exported page's img{display:block}`).
- **Available in Alpha without `FEATURE_3D`.** The model kind and the 3D model element's
  insert, poster, turn and PowerPoint parts are in Slides and Website & App whatever the
  switch says; the 3D editor, Edit in 3D editor, and the model library's own editor-side
  parts stay behind `FEATURE_3D`. The model library browser (`pickModel`) is offered in the
  fly-through's picker. three.js loads only when a document has a 3D model fly-through or a 3D model element
  is inserted (the budgets of scene3d-embed.md hold).
- **Editor.** 4.4.

### 3.3 Depth road (`road`)

- **Units.** The road's units are the light field's: one unit is one pixel of a 1080 px
  high frame (`fly-through/road/camera.ts`, `unitPx = height / 1080` CSS px a unit), so a road
  looks the same at any frame size; `D = 1080 / (2 · tan 21°)` ≈ 1407 units, the light
  field's default camera distance. `width` (the half width) defaults to the frame's width
  in units (1920 at 16:9); `planes` gets only the track, so it reads `width` from the fly-through
  the layer or the still was last given with that track (`rememberFlyThrough`).
- **World.** Billboard i stands at `z = −at[i]` (`at[0] = 0`, `at[i] = at[i−1] + gap[i]`)
  with `x_i = bend_i × width` and `y_i = rise_i` (absent 0). At rest at stop i the camera is at
  `(x_i, y_i, −at[i] + D)`, so
  the billboard fills the frame exactly. Between stops it travels along a smooth curve
  through the stops (a Hermite curve in x and y against the distance travelled with Catmull-Rom
  tangents, so its slope is continuous through the stops), turning to follow it (yaw at
  most 8°, eased to 0 at each stop by `sin(π u)` of the move's progress, so a billboard at
  rest is never seen turned).
- **Planes** (`roadPlanes`, `fly-through/road/space.ts`: the space engine's planes, 9.3 and 9.8).
  At rest only the stop itself shows (no transform, opacity 1). In flight: the stops passed
  fade out over `0.6 D` past their stop (gone before the camera reaches their plane, `D` past
  it); the arriving stop fades in over the first 25 % of the move and, like every stop ahead,
  by its distance (`1 − ahead / 9000`); the one or two past it show only in flight
  (`× sin(π u)`) (`billboardShot`, the space's `show: 'ahead'`). Each plane carries the
  camera's perspective in its transform (`perspective(D) matrix3d(…)`), so a turned camera
  turns the planes about itself and an exported deck lays them out in depth too. Nearer is in
  front.
- **Scenery** (`fly-through/road/themes.ts`, `scene.ts`). A light field (docs/spec/video.md, 14)
  whose camera is the road's (`fieldCamera`: at the camera, looking `D` ahead along its yaw,
  fov 42°): themes are recipes of its `grid` and `tunnel` forms, dust and glows (`neon`: a
  grid tunnel in magenta and cyan; `sunset`: a grid floor running to a low sun over a sky
  gradient; `night`: strand tunnel with dust over a deep blue `#08122a`, its far glow at alpha
  0.35; owner, 2026-11-29, from the video audit: lifted from `#02040c` and 0.2 so boards over
  the default space, whose field this is (9.2), stay readable). A theme's layers are written relative to the
  camera and ride with it, while their content stays still in the world: a grid's `phase`
  is the distance travelled (its rings stand), a tunnel's `phase` and `spin` follow its
  move (its waves stand), and a dust layer is drawn as three cells of the road ahead (cell
  k always in the same slot, so always the same specks; the farthest fades in as it comes,
  the nearest is dropped once wholly behind the camera). So the scenery never ends however
  long the road. A fly-through's own `field` stands in the world as written; it only takes the
  road's camera. The field's clock is a second a stop (`t × 1000` ms: twinkle, flow). Each
  theme is readable behind text: its light faint over the middle of the frame and a darker
  band (the theme's colour, darkest from 16 % to 64 % of the height) laid over the light.
  Drawn by `lightfield/draw.ts` (`import()`) on a canvas the frame's size at the device
  pixel ratio (at most 2048 a side).
- **Landscapes** (coordinator and owner, 2026-11-27, Alpha; the ski and racing pilots needed
  real outdoor scenes). One general mechanism, not per-template drawing: a theme may carry a
  `landscape` (`fly-through/road/landscape.ts`, pure 2D canvas drawing, seeded, no WebGL and no
  pictures, so the non-WebGL runtime stays within its 40 KiB), painted with the road's camera
  (fov 42°) under the light field. Its parts, each optional but the ground:
  - **backdrop**: a sky gradient, a sun with its glow, soft clouds drifting by the driver's
    clock, mountain or hill ridges (snow above a snowline where they have one); far away,
    they turn with the camera's yaw and never come nearer;
  - **ground**: the plane `groundY` units below the camera's level (absent −540, the frame's
    bottom at rest; lower lifts every board on posts), its colour from the horizon to the
    frame's bottom; and the **course** along the camera's own path (it follows the bends
    and the rises, 3.3 World): a surface of its colour and half width (absent the slide's),
    with kerbs (stripes of two colours along both edges) or plain edge lines;
    Ice channels add `course.walls` (`height`, `color`, `inner`, `lip`, optional `bank`): the wall base follows the course and a signed bend raises the outside wall, not a constant heading. `course.lanes` has `color`, `count` and optional `markers`; it draws evenly spaced surface lines and optional inner blocks every 400 world units, without requiring walls.
  - **trackside props**: rows along both sides of the course, at a spacing and an offset
    from its edge, one of `pine` (a snowy pine), `tyres` (a wall of stacked tyres),
    `armco` (a steel barrier on posts), `grandstand` (stepped stands with a seeded crowd),
    `cone`; seeded per slot along the road, so the same props stand at the same places
    whoever draws them, scaled by distance and fading into the haze, so the camera flies
    past them;
    Additional prop kinds are `floodlight`, `fence`, `flags`, `hut` and `rock`.
    Seeded `stars?: { count: number; alpha: number }` stay still in reduced motion;
    floodlights glow only with `night?: { glow: string }`. Light mode draws one row per side.
  - **gantries** (`posts`): every billboard stands on two posts from its bottom edge to the
    ground, the boards held beside or over the course. Nothing is drawn where the board
    itself stands: the board is its slide or section (owner report, 2026-11-29: the dark
    "screen" faces read as stray semi-transparent boxes wherever the content was not laid out
    on its board, on a website always; acceptance `a gantry holds no dark screen: only its
posts are drawn, nothing over the board`); with `start`, the first board
    carries a row of five start lights inside its top band (the first slide keeps its top 20 %
    free), red while the driver is below 0.05 and green from there (the move from the first slide to the second turns them green and the camera
    launches); with `finish`, the last board carries a chequered banner inside its top band
    and a chequered stripe crosses the course under it;
  - **weather**: falling snow (screen flakes falling by the clock and drifting with the
    travel);
  - **foreground**: a first-person view in the frame's bottom margin, under the slide's
    content (the fly-through is always behind the elements) and never above 14 % of the frame's
    height: `skis` (two ski tips and the pole tips) or `car` (a single-seater's nose, front
    wing and front wheels; generic racing, never a real series' or team's name, logo or
    livery); still at rest, swaying a little in flight (`sin(π u)` of the move).
    The light mode draws one row of props a side, a third of the flakes, no cloud softness and
    no kerb stripes; reduced motion holds the clock at each stop (cuts), so nothing falls,
    drifts or sways. A stop's `rise` (road: units, −3000 … 3000, absent 0) lifts its billboard
    and the camera's path and the course with it (gentle elevation); the bends stay `bend`.
    Themes: `snow` (a ski course between snowy pines under a blue sky with white mountains,
    falling snow, `skis` optional through the fly-through's `foreground`), `circuit` (an asphalt
    race track with red and white kerbs, tyre walls, armco and grandstands on green grass
    under a summer sky with hills, every slide on a gantry, start lights and a chequered
    finish, the `car` foreground optional). A road's own `foreground` (`'skis'`, `'car'`
    or `null`; absent: the theme's, none for both) chooses the first-person view. Their
    light fields are empty and their bands off. The theme chooser (4.6, Scenery) and
    `setFlyThrough {theme, foreground}` offer them; a 3D space's `environment.theme` takes them
    too (drawn with the space camera's place and heading, without gantries).
    The ice landscapes are `ice-forest` (wooded channel), `ice-alpine` (open mountain channel), `ice-night` (floodlit channel), and `ice-oval` (flat floodlit skating surface, two lane lines, no walls). All use seeded 2D canvas paths without images or a required foreground.
    Acceptance (`fly-through/road/landscape.test.ts`): `the snow landscape draws its sky, mountains,
ground, trees and snow under the light`, `trees stand in the world as the camera flies
past them`, `the light mode draws fewer trees and flakes`, `reduced motion holds the snow
still`, `the start lights are red at the first stop and green once the move starts`,
    `the course follows the camera's bends and rises`, `the foreground stays in the bottom
margin and sways only in flight`; the other themes draw as before.
- **Billboards.** In `show` mode the host lays out the slides by `planes` (2.4); in `edit`
  mode the backdrop draws the next three billboards ahead (light: the next one) as still
  pictures of those slides on the road, so the page mode shows where the road goes: each a
  frame-sized board in true perspective, its bottom edge on the road's surface at its z (a
  grid theme's floor, else the frame's bottom at rest), scaled by its distance, the nearer
  in front (`faceRects`, `fly-through/road/paint.ts`). The canvas's shot carries the slides'
  pictures (`FlyThroughShot.faces`, `fly-through/slide-faces.ts`, one per page object). The
  kind cannot render slides: the host gives the layer their pictures with
  `setFlyThroughFaces(layer, (index) => Promise<dataUrl | null>)` (`fly-through/faces.ts`, tiny,
  imported without the kind); calling it again asks for them anew.
- **Stills** are PNG (`OffscreenCanvas` where there is one), cached for the session by the
  fly-through, the stops, `t` and size; a still at most 640 px a side is a thumbnail and is drawn
  in the light mode.
- **Editor.** 4.6.

## 4. The editor

### 4.1 Two modes

- **Fly-through** (a toggle button in the status bar next to Slide Sorter, `data-command="panel.status.fly-through"`,
  on decks, videos (2.7) and website pages, never on app screens; the artboard editors have no View menu, so
  command search finds it by that id and its aliases): switches between **Page mode** (the
  default; slides are edited as today, the fly-through shows behind them, locked) and **Fly-through
  mode**. On a deck without a fly-through, Fly-through opens the kind chooser: Platformer, 3D model,
  Depth road (each with a still preview), and None. Platformer sets a strip with the theme
  `meadow` chosen as the theme picker chooses it (its pieces, layers and hero copied in, 3.1;
  one undo step), Depth road a road with the theme `neon`; 3D model sets nothing and shows its
  panel, whose model picker (library or file) sets the 3D model with that model, one undo step
  (4.4); None goes back to Page mode.
- **Fly-through mode:**
  - the canvas shows the current stop with the fly-through editable: the slide's elements dimmed
    (40 %) and locked;
  - a **ribbon** along the bottom (in place of the speaker notes pane; on a website above
    the pages bar) shows the whole fly-through as a strip of still pictures, with a marker for each
    slide's stop (numbered as in the rail); clicking a marker goes to that slide; dragging the
    space between two markers changes the arriving stop's `gap` (strip and road; a quarter
    to ten times the kind's default, one undo step per drag). A default gap is 120 px on the
    ribbon; a model's stops are evenly spaced;
  - between two markers, a **transition chip** shows the arriving stop's motion and
    duration and opens the transition panel: duration, ease and, for a model, the motion;
  - a side panel for the kind (4.3–4.6), and the **Preview transition** button (2.4);
  - Done (or the toggle, or Escape) goes back to Page mode; Escape during Preview transition
    stops the preview and stays in Fly-through mode. Slide Sorter, Outline view and Slide Master
    leave Fly-through mode.
- Every fly-through edit is one undo step (`editor.mapDocument`), as for any document change.
- **Templates** ship with their fly-through; a user mostly edits text. A template file
  (`packages/templates/templates/<slug>.json`, its own format, not a `.glad`) carries a deck's
  `flyThrough` at its top level and a website page's on that page, its `stops` keyed by the
  template's page and section ids; `docFromTemplate` copies it, the template schema
  (`packages/templates/schema/template.json`) and `validate.mjs` check it with
  `sanitizeFlyThrough`. Six deck templates (two per kind) and three website templates (one per
  kind) ship in Alpha. Acceptance: `a template with a fly-through opens with its fly-through and stops`.
- **Library models in templates** (coordinator, 2026-11-27, Alpha; the sports pilot found
  that a GLB embedded in a template lands in its template shard, about 12 KB at the median,
  so every template opened from that shard downloaded the model). A template names a model
  of our 3D model library by reference, never by its bytes: `model:<library id>` in a model
  fly-through's `src`, a space object's `src` and a 3D model element's `src`
  (`template-rules/model-sources.mjs`, the one list of where models are, as
  `picture-sources.mjs` is for pictures). The editor turns each reference into the GLB
  itself when it opens a template (`inlineTemplateImages`: the file from our own origin,
  `modelUrl` of `@gladoffice/model-library`, `models/<id>.glb` beside the template files,
  cached by the browser), as it inlines library pictures, so a document is self-contained
  and works offline: a `.glad` always embeds its models (docs/format/glad.md), an export
  copies them as before. A reference whose file cannot be loaded drops the model (a fly-through
  without its object is dropped by `sanitizeFlyThrough`; a space object or a 3D model element
  is removed). The template tools resolve references from the library's files on disk
  (`inlineAssetsForRender`, `fly-through-check.ts`, the CLI's `designFromTemplate`). The
  validator refuses an embedded GLB in a template and a reference to a model that is not
  in the library. Acceptance: `a template's library model is inlined when the template
opens` (`utils/inlineImages.test.ts`), `the validator refuses a GLB embedded in a template`
  (`packages/templates`), `a fly-through check resolves library models from disk`.
- **Lighter library models** (`tools/model-library/lighten-glb.mjs`): re-encodes a GLB's
  pictures smaller (each at most 1024 px a side by default, JPEG where the picture is opaque,
  PNG where it has transparency), geometry and everything else untouched, our own code over
  ImageMagick (a tool of the authoring machine). Run over the library's models above 600 KB
  where their renders keep their look (ASSET-MODIFICATIONS.md, Model library). A library
  run also writes each file's new size into `catalogue.json` (`bytes`, which the catalogue
  test compares with the fetched file), and `--sync` does only that, for a library whose
  files changed without the catalogue (`syncBytes`, `tools/model-library/lib/catalogue.mjs`).
  Acceptance (`tools/tests/lighten-glb.test.mjs`):
  `a lightened GLB keeps its geometry and gets smaller pictures with the right types`,
  `the catalogue's bytes follow the files`.

### 4.2 Page mode details

- The fly-through is drawn behind the slide's elements at the current stop. Clicking on it
  selects nothing (the click goes through to the page, as on the background).
- **Model kind:** the object is the exception: it can be selected on any slide (a hit test
  on its sphere), showing the rotate and move gizmo; dragging the gizmo sets **this slide's**
  pose (one undo step). Escape clears the selection.

### 4.3 Platformer (Fly-through mode)

- **Palette** (the side panel): Tiles (the theme's blocks, a step and a gap), Props, Hazards
  and Coins from the theme, and the library's pieces of the theme's style found by the search
  (as props); drag one onto the canvas or the ribbon to place it (it belongs to the stop whose
  frame it was dropped in, centred on the pointer; a coin, or a block dropped well above the
  ground, keeps the height it was dropped at), or click it to place it on the ground right of
  the hero; drag a placed one to move it, Delete to remove it (boxes over the canvas,
  `components/fly-through/strip/Overlay.svelte`).
- **Hero picker:** the theme's heroes (rigged characters with walk poses, of its style only),
  and None.
- **Terrain theme** select, and the ground line height. The picker names all eight ST1 themes.

### 4.4 3D model (Fly-through mode)

- **Model:** From the model library, or a file; Replace.
- **Pose** of the current stop with the gizmo (rotate rings, a move handle, a scale handle)
  and numbers (x, y, size, rx, ry, rz); **Same as previous**.
- **Transition panel:** straight, spin 360, bounce, burst and reassemble; duration.

### 4.5 Website & App (Fly-through mode)

The same mode on a website page: the stops are the page's sections in order, the ribbon
shows them as markers, and the kinds' panels are the same. Preview transition scrolls the
canvas from the current section to the next one. App screens have no fly-through in Alpha.

### 4.6 Depth road (Fly-through mode)

- **Route map:** a top-down view of the road with each stop a dot (numbered, the current
  stop marked) and the camera's path through them; dragging a dot sideways sets its `bend`,
  along the road its `gap` (500 to 20 000 units; the first stop has no gap), one undo step a
  drag. A focused dot takes the arrow keys: left and right bend by 0.05, up and down move it
  by 100 units (Shift: five times), one undo step a press.
- **Scenery theme** select. The picker names all four ST1 ice landscapes.

## 5. Output and fallbacks

| Output                        | The fly-through                                                                                                                                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canvas, thumbnails, sorter    | 2.3                                                                                                                                                                                                   |
| Present, presenter view       | 2.4                                                                                                                                                                                                   |
| PNG, JPEG, PDF, print, SVG    | each slide's stop as a still behind its elements                                                                                                                                                      |
| HTML and website export       | the deck plays its moves with the fly-through runtime (below); every slide's still is an `<img>` behind it, the first paint and the fallback without JavaScript; reduced motion: the stills and a cut |
| Video export (MP4, WebM, GIF) | each slide's time shows its stop at rest; the move between two slides is the transition's time, drawn frame by frame (below)                                                                          |
| PowerPoint                    | below                                                                                                                                                                                                 |

- **The fly-through runtime** of an exported deck or site: `js/fly-through-<kind>.js`, one
  self-contained module per kind built with the worker pipeline (`?worker&url`, as the 3D
  model viewer), written only when the document has a fly-through of that kind; a single HTML file
  inlines it. No three.js except in `fly-through-model.js`; no GSAP, no third-party animation code.
  Its data is the fly-through (with stills by reference to `assets/`) in a
  `<script type="application/json" id="gladoffice-fly-through">`. Budgets (Brotli):
  `fly-through-strip.js` ≤ 24 KiB, `fly-through-road.js` ≤ 40 KiB, `fly-through-model.js` ≤ 200 KiB.
  Each runtime is one file that loads nothing else: the worker build inlines every `import()`
  its kind makes (`apps/web/config/self-contained-workers.ts`), the build report lists each
  worker chunk's imports (`workerImports`) and `flyThroughRuntimeChecks` refuses a runtime that has
  any. The editor's own lazy parts stay out of the runtimes (the model's poster drawing and
  stale-poster redrawing come with `loadFlyThroughKind`, `setModelPoster`, never with the runtime,
  which shows the stored posters). No runtime holds the glTF decoders (meshopt, Draco,
  KTX2): inlined, they compile WebAssembly and resolve files against the module's address at
  load, which a presented page's policy (no `wasm-unsafe-eval`) and its `blob:` script refuse;
  `flyThroughRuntimeChecks` fails on them.
  **The CLI writes the same files** (`convert --to html` and the MCP `convert`; conversions.md,
  Headless exports). The export runs on the CLI's design page in a local browser, where `?worker&url`
  has no app origin to point at: `design-page.mjs` gives each runtime entry an address under the
  page's own origin (`/runtimes/<name>.js`) and the CLI answers it from `dist/site-runtimes/<name>.js`
  of the package, which `build.mjs` writes with esbuild (one self-contained ES module per entry, the
  worker pipeline's target; a checkout bundles the one asked for in memory), so a deck or website
  exported from the CLI carries the same `js/fly-through-<kind>.js` within the same budgets. An
  address nobody answers never turns into an empty file: the export fails.
  **One theme in a runtime** (2026-12-10): the strip, road and space drawing code reads its
  theme from a registry (`fly-through/theme-registry.ts`), never from the theme lists. The
  editor's kind loader (`fly-through/load.ts`) imports the lists, which fill it with every
  theme; an export writes the one strip or road theme the fly-through draws into its data
  (`FlyThroughData.themes`, `themesData`: a strip's or a road's theme, a space environment's
  road theme, under the id the fly-through names, an unknown id the first theme), and
  `startFlyThrough` adds it before it runs, so a runtime carries no theme of its own. The
  package's `sideEffects` names the two lists, as a bundler leaves out a module imported only
  for its effect otherwise. Saved per runtime (esbuild, minified, Brotli; 2026-12-10): strip
  17.2 → 13.5 KiB, road 30.7 → 29.3, space 30.7 → 29.2, space-3d 163.0 → 161.6. Acceptance
  (`fly-through/theme-registry.test.ts`): `the data carries the deck's one strip or road theme
under the id it asks by`, `the drawing code reads the editor's themes, and a runtime's from its
data`, `a bundle keeps the lists that fill the registry, and a runtime carries none`.
  A deck's runtime (`fly-through/site/runtime.ts`) listens to the deck runtime's `gladoffice:slide`
  event (`{ from, to, how, hold(promise) }`, sent on every slide change; the slide's builds
  wait for the promises held): it plays the move with `playFlyThroughMove`, laying the exported
  slides themselves out by `planes`. While its live layer draws, the slides' stills are hidden
  and their fills are transparent (a fly-through's slides have none). A website page's backdrop is
  a sticky box at the top of its body (`z-index: -1`, under the page's content).
- **Video export** (`export/video/fly-through.ts`): a deck or a video (2.7) with a fly-through plans each slide's stop and
  the move it enters with (`moveDuration`, at most the slide's time; a shorter slide plays it
  faster) in place of its transition. Every frame draws the slide's fill (captured on its own,
  without the elements), the fly-through's picture at the frame's t, then the slide; in a move both
  slides' fills (the arriving one fading in by the move's progress), the fly-through at
  `t = moveT(...)` and the two slides laid out by the kind's `planes(track, t)`, their CSS
  transforms as 2D matrices (a road's perspective included; a turned plane drawn flat, as
  other 3-D turns in the video). The fly-through's picture is the kind's `still` at t, drawn on the
  page (a still may need the DOM or WebGL) and handed to the worker like the artwork and
  caption pictures; a slide at rest reuses it. In a move the still is told the move's way
  (`moving`, the frame's `under.moving`), so a strip's hero walks and jumps; at rest it is the
  slide's still with the boards in view (11.5, The pictures show them too: `restShot`,
  `fly-through-picture.ts`, the stills' own `drawStill`, which also lays a 2D canvas or flat foreground over the world), so a camera stop's overview
  shows the boards' slides, not blank cards, as the deck's stills and the show do (11.4). The planes run wherever the frames run (the
  worker or the page). A road's billboards past the arriving one are not drawn in the video
  (their slides are not loaded). Acceptance (`export/video/fly-through.test.ts`):
  `a deck with a fly-through exports video whose frames between two slides show the move`.
- **A deck's fills:** the export writes each stop's slide fill (`fills`); the runtime paints
  them under the live layer (the stop at or before t, the next one's over it by the move's
  progress), so a slide's background colour stays: page fill, fly-through, elements, as Present
  draws them. Acceptance (`fly-through/site/runtime.test.ts`):
  `an exported deck paints each slide's fill under the live fly-through`.
- **A single file of several website pages** (`singleHtmlFile` puts each page in its own
  `[data-html-page]` root): each page with a fly-through gets its backdrop and its data
  (`<script type="application/json" data-gladoffice-fly-through>`) first in its root, and each
  kind's runtime is inlined once; every runtime starts the fly-throughs of its own kind, each in
  its root (`readFlyThroughBlocks`). Acceptance (`fly-through/site/export.test.ts`):
  `a single file of a multi-page website gets each page's fly-through and each kind's runtime once`.
- **Where it is wired** (`fly-through/site/export.ts`, `fly-through/pptx.ts`): the HTML export adds the
  data and runtime after the folder's scripts are split out (`withFlyThrough`); the PowerPoint
  export makes its copy in `toPptx` (export/pptx-file.ts), the one funnel of every PowerPoint
  save and export.
- **PowerPoint:** every slide gets its stop's still as its background picture
  (`p:bg` blip fill) and the transition that maps: a strip `push` from the right (from the
  left going back is PowerPoint's own), a road `zoom` (in), a model none: the object becomes a
  3D model (`am3d:model3d`, docs/spec/pptx-3d.md) on every slide, named `!!fly-through-object` so that
  PowerPoint's **Morph** (written as each slide's transition) moves it between its poses, with
  the stop's poster as its fallback picture (`withFlyThroughModels`, `fly-through/model/pptx.ts`: a
  frame-wide 3D model, first on the slide so it stands behind the slide's elements, the pose
  in its `am3d:trans`).
- **The PowerPoint notice** (`flyThroughPptxLosses`, `fly-through/pptx.ts`, one case per kind): after a
  PowerPoint export the app says "PowerPoint leaves out: …" (a toast; the CLI warns
  `fly_through_not_in_pptx`), naming only what this fly-through uses that PowerPoint does not play: a
  strip's hero's walk and jumps and its parallax layers; a road's flight along the road; a
  model's bounce and burst moves (straight and spin map to Morph); a canvas's lean (with
  depth) and its decorations' lift (with depth). A fly-through that maps whole names nothing (a
  fixed camera always maps whole: 13.6).
  Acceptance (`fly-through/pptx.test.ts`): `the PowerPoint notice names what the fly-through loses, per kind`.
- **The CLI** (`gladoffice convert`, `render`): a strip's stills are made in Node (SVG); a
  model's stored posters are used; a road needs a canvas, so without the browser bridge its
  stills are left out with a notice.
- **`render` and the MCP `render`** (owner request, 2026-11-27, so agents see the moves):
  every page of a deck or a video with a fly-through is drawn over its stop's still (the headless
  page's `mountRenderedPage` with `pageShot`). With `--transitions` (MCP `transitions`) and
  `--time`, a frame inside a move is drawn as the video export draws it: both pages' fills
  (the arriving one fading in), the fly-through's still at `flyThroughDrive`'s t drawn moving
  (the export's `flyThroughStillUrl`), and the two pages without their fills laid out by the
  kind's planes (`planeMatrix`), each revealing page at zoom reveal's share for its stop (11.3).
  As in the export, the frame is black where no page or fill paints (a scene with a
  transparent fill over a 3D model shows black, not white). A video's time is its
  clock; a deck with a fly-through takes `--time` on its video export's clock (each slide's time
  and its move, `planVideo`). Acceptance (`packages/cli/tests/render-fly-through.test.ts`): `a
rendered frame mid-move differs from both rest frames and matches the export's frame`,
  `a rendered frame mid-move fades a revealing scene's body and is black under a transparent fill`.

## 6. AI, the CLI and MCP

The design op catalog (`packages/artboard/src/agent/design-ops.ts`, group `flyThrough`), on decks, videos
and website pages (`page` names the website page; a deck or a video ignores it):

| Op                     | Fields                                                                                                                         | Does                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `setFlyThrough`        | `kind` (`strip`, `model`, `road`, or `null` to remove), `theme?`, `hero?`, `ground?`, `src?`, `field?`, `foreground?`, `page?` | adds, replaces or removes the fly-through; a model's `src` is a GLB data URL |
| `setFlyThroughStop`    | `stop` (a slide's page id or a section's element id), `gap?`, `duration?`, `ease?`, `motion?`, `pose?`, `bend?`, `rise?`       | sets the move arriving at a stop and its pose; `null` clears a field         |
| `addFlyThroughItem`    | `stop`, `dx`, `role`, `asset?`, `w?`, `h?`, `y?`, `layer?`, `id?`                                                              | places a strip item                                                          |
| `setFlyThroughItem`    | `id` and the fields to change                                                                                                  | moves or resizes an item                                                     |
| `removeFlyThroughItem` | `id`                                                                                                                           | removes an item                                                              |

`design read` shows the fly-through: its kind, theme, stops (gap, duration, motion, pose) and items
by stop. The ops are an op group (`agent/fly-through-ops.ts`, `DesignOpGroup`, as the video ops):
the CLI registers it on start, the in-app agent while a deck or website is open
(agent/lazy.ts), so design-ops.ts and every first open stay as they were. `setFlyThrough` keeps
the stops and items when the kind stays; `hero` names an asset already in the fly-through's
`assets` (the strip line's theme and hero pickers copy the SVGs and sample the frames). A
new strip, or a strip given another `theme`, takes the theme as the theme picker does (3.1:
its pieces, layers and hero copied in; the host reads them from the SVG library before the
batch, `prepareFlyThroughPresets`, as it does a `preset`'s); without the library the op is
refused, naming the theme. The CLI and the MCP server take the same ops (`design apply`); the guide gets a
**fly-through-recipes** topic with one recipe per kind (`guide design fly-through-recipes`, the MCP
`guide("design", "fly-through-recipes")` and the `gladoffice://guide/design/fly-through-recipes` resource, and the
in-app `guide` tool; `guide design flyThrough` stays the op listing). Every op is one undo step in the app.

### 6.1 Recommended styles

Each kind has a short list of styles from the style catalogue
(`packages/stylepick/data/styles.json`, the ids a template's `styles` and `design create
--style` take), the best fit first. They are advice for the AI, the CLI, the MCP server and
template authors, not a rule: any style may sit on any fly-through, and no UI shows them. The code is
`fly-through/styles.ts` (`FLY_THROUGH_STYLES`); the `setFlyThrough` op's description, which `guide design flyThrough`,
the MCP `guide` tool and the in-app agent all print, lists it for every kind that exists, and
this table is the same list (`fly-through/styles.test.ts` compares them).

| Kind     | Styles                                                                            | Why                                                                 |
| -------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `strip`  | `pixel-platformer`, `pixel`, `retro-console-3d`, `flat-vector`, `bold-cartoon`    | the pixel themes (meadow, cave) and the vector ones (park, toytown) |
| `model`  | `minimalism`, `soft-3d`, `glassmorphism`, `liquid-glass`, `product-design-sketch` | one object on calm slides, like a product shot                      |
| `road`   | `retro-futurism`, `synthwave`, `neon`, `cyberpunk`, `vaporwave`                   | the light field's neon, sunset and night roads                      |
| `canvas` | `isometric`, `paper-layers`, `paper-sculpture`, `editorial`                       | a scene that is drawn or built; any style works                     |
| `space`  | `immersive-3d`, `soft-3d`, `clay`, `space`, `holographic`                         | a scene in depth; `space` is the catalogue's "Deep space"           |
| `fixed`  | `flat-vector`, `minimalism`, `space`, `editorial`                                 | one calm scene that changes in place, drawn in shapes               |

`canvas` and `space` are listed here for the kinds specced in their own sections; the code
and the op's description take them when the kinds exist (`FLY_THROUGH_STYLES` is keyed by every kind).
The nine fly-through templates keep the styles they were drawn in (`styles` names the artwork, not
the fly-through).

## 7. Budgets

- Nothing of `fly-through/` but its types is in the initial shell or in any first open
  (`tools/check-web-build.mjs`, `flyThroughLazyErrors`, tools/check-web-build/fly-through.mjs):
  `FlyThroughBackdrop`, `fly-through/play.ts`, the stills, the kinds, the show's `FlyThroughShow` and
  `FlyThroughPlanes`, the ops and `components/fly-through/` load with `import()` when a document has a
  fly-through or Fly-through mode opens. The exceptions are small and draw nothing: the file's reader and
  writer (`fly-through/sanitize.ts`, `fly-through/edit.ts`), the hosts' `fly-through/shot.ts` and the names
  (`fly-through/names.ts`). The first-open budgets (`firstOpenMs` in `kindBuild`) are unchanged.
- The runtimes' budgets: 5.
- **Offline.** What draws the kinds, their stills and the slides' pictures (58 KB Brotli) is fetched
  while idle with the on-use parts of Slides and Design (`artboardOnUse`,
  apps/web/src/kind-build-rules.ts), so the first drawing of a fly-through and its first export to
  PowerPoint work offline. What needs three.js (190 KB: a 3D space's objects and bodies, the live 3D
  model) is not kept, as for 3D models elsewhere: offline it is there only once it was drawn online;
  a model fly-through is exported from its stops' posters, where they are up to date. Acceptance (`apps/web/tests/shell-registry.test.ts`):
  `what a fly-through loads to be drawn or exported is kept for a first offline use, but for WebGL`.

## 8. Acceptance

Engine (`packages/artboard/src/fly-through/*.test.ts`):

- `the track puts each stop at the sum of the gaps before it, with each kind's defaults`
- `a new slide is a stop at once and a deleted one takes its stop and items with it`
- `moveT eases t from one stop to the next over the arriving stop's duration and back`
- jumps of several stops: 11.5
- `scrollT maps a page's scroll to t over its sections' tops`
- `reduced motion cuts: t goes straight to the arriving stop`
- `sanitizeFlyThrough clamps numbers, drops stray stops, foreign assets and outside references`
- `a fly-through saves to .glad as a core field and opens with its stops and items`
- `the JSON Schema accepts a file with a fly-through and the reader opens it`
- `the fly-through modules are imported only on use`

Platformer (`fly-through/strip/*.test.ts`):

- `the hero's feet never slide: the walk phase is the distance over the stride`
- `the hero jumps each block, hazard and gap with the clearance and lands past it`
- `a step makes the hero jump up onto it and down off it`
- `overlapping jumps merge into one arc`
- `a coin pops when the hero passes it and comes back going back`
- `parallax layers move at their factors of the camera`
- `a strip's still is SVG made without a canvas`
- `choosing a theme copies the SVGs it draws into the fly-through`
- `a band ground draws its marks along each ground segment and none over a gap`
- `setFlyThrough with a new strip theme copies its SVGs` (`agent/fly-through-ops.test.ts`)
- `the picker lists a new theme by its name` (`components/fly-through/strip/Panel.test.ts`)
- `the pool theme offers only swimmers`
- `a swimming theme's hero passes blocks, hazards and gaps without a jump`
- `a hero's idle and jump frames are the rig's poses with the asset's own laid over them`
- `a hero picked again rests in its asset's own idle pose: the swimmer lies flat` (needs the library)
- `an extra bone on the root stays under the lowest foot in every frame: the surf rider's board` (needs the library)
- `a theme without a foreground band has no foreground key`
- `setFlyThrough with the surf-sea theme copies its SVGs` (`agent/fly-through-ops.test.ts`)
- `setFlyThrough with the pool theme copies its SVGs` (`agent/fly-through-ops.test.ts`)

ST1 ice road (`fly-through/road/landscape.test.ts`):

- `the ice channel's walls follow the course and the outer wall rises in a bend`
- `floodlights glow only in a night landscape`
- `the night field, the default space's, is lifted so boards stay readable` (`fly-through/road/scene.test.ts`)
- `stars stand still in reduced motion`
- `the ice oval draws lane lines and no walls`
- `the light mode draws one row of props a side in the ice themes`

3D model (`fly-through/model/*.test.ts`):

- `straight interpolates the position and size and slerps the rotation`
- `spin adds one turn, bounce arcs and lands, burst flies apart and comes back`
- `a stop without a pose takes the previous stop's`
- `a stale stop poster is redrawn without an undo step`
- `the 3D model element and the 3D model fly-through are offered in Slides with FEATURE_3D off`
- `the 3D editor and Edit in 3D editor stay behind FEATURE_3D`

Depth road (`fly-through/road/*.test.ts`):

- `at rest the camera stands where the billboard fills the frame`
- `the camera flies along a smooth curve through the bends`
- `billboards ahead fade with distance and a passed one fades before the camera reaches it`
- `the light field's camera follows the road's`
- `the scenery stays in the world as the camera flies through it` (`fly-through/road/scene.test.ts`)
- `the light mode draws a third of the strands and specks and no bloom`
- `in edit mode draws the next three slides ahead as pictures, the light mode only the next` (`fly-through/road/layer.test.ts`)
- `in edit mode the billboards ahead stand on the road, scaled by distance, the nearer in front` (`fly-through/road/faces-place.test.ts`)
- `a dot a stop; dragging one sideways bends the road and along it sets its gap, one undo step` (`components/fly-through/road/Panel.test.ts`)

Editor (`components/fly-through/*.test.ts`):

- `Fly-through switches between Page mode and Fly-through mode`
- `a deck without a fly-through offers every kind`
- `picking the 3D model fly-through's model on a deck without a fly-through sets it, one undo step`
- `the ribbon shows a marker per slide and dragging between two sets the gap`
- `a fly-through edit is one undo step`
- `in Page mode the fly-through is locked and a click goes through to the page`
- `the 3D model is posed per slide with the gizmo in Page mode`
- `Preview transition plays the move to the next slide and gives the canvas back`

Exports and ops:

- `a deck with a fly-through exports to pptx with each stop's still as the slide background and its transition`
- `a model fly-through exports a 3D model on every slide with Morph`
- `the HTML export writes the fly-through runtime for its kind only and stills behind every slide`
- `convert glad→html writes each fly-through kind's runtime as the real script, not the export page` (`packages/cli/tests/design-site-runtimes.test.ts`; the built package carries them: `tests/dist.test.ts`)
- `a deck with a fly-through exports video whose frames between two slides show the move` (`export/video/fly-through.test.ts`)
- `an exported deck paints each slide's fill under the live fly-through` (`fly-through/site/runtime.test.ts`)
- `a strip's parallax layers and ground follow the scroll by CSS where the browser has scroll timelines` (`fly-through/site/scroll-css.test.ts`)
- `a single file of a multi-page website gets each page's fly-through and each kind's runtime once` (`fly-through/site/export.test.ts`)
- `fly-through ops set the fly-through, its stops and items and undo as one step` (`agent/fly-through-ops.test.ts`)
- `every fly-through op is in the CLI and MCP catalogs` (catalog parity)
- `guide design fly-through-recipes returns the fly-through recipes` (`packages/cli/tests/guide.test.ts`, the MCP resource in `mcp.test.ts`)
- `each fly-through kind lists styles that exist, the setFlyThrough description shows them and the spec table matches` (`fly-through/styles.test.ts`)
- `the fly-through runtimes stay within their budgets` (`tools/tests/check-web-build-lazy.test.mjs`)

E2E (`e2e/web/slides-fly-through.spec.ts`, Chromium; Firefox and WebKit at the end of the block):

- `a platformer flyThrough plays in Present: the hero walks to the next stop`
- `Fly-through mode places a coin and the preview jumps it`
- `a 3D model fly-through poses per slide and exports to pptx`
- `a deck without a fly-through gets a 3D model fly-through from its model file, and undo takes it away`
- `a depth road deck exports to HTML and the next slide flies in`
- `an exported website's fly-through follows the scroll at desktop, tablet and phone widths` (`e2e/web/site-fly-through.spec.ts`)
- `a landscape preset adds background layers that Present draws`, `a board's shape is chosen in the canvas panel and undone as one step` (`e2e/web/fly-through-layers.spec.ts`; 12, 10.1)

## 9. Space (`space`)

Owner decision, 2026-11-27 (Alpha; scope revised the same day): a fourth fly-through kind, a 3D
world in which every slide (or section) is a **board** at any position and orientation, the
camera has a view per stop (by default the one that frames the board) and flies a smooth
path between them, past 3D objects (each posed per stop), through an environment (the light
field, sky, fog, stars, clouds), and over built-in bodies: an Earth globe whose stops can be
cities, the Moon and the Sun. The 2D Prezi-like plane is a separate kind, `canvas`, with its
own spec section (another lead). After `space` works, `road` and `model` are drawn by the
space engine (9.8); their files do not change. Converting a fly-through from one kind to another
is a Beta decision: no conversion UI.

Code: `fly-through/space/` (the kind), `components/fly-through/space/` (Fly-through mode). The types are in
`types-fly-through-space.ts`, re-exported by `types-fly-through.ts`.

### 9.1 The model

Units are the road's (3.3): one unit is one pixel of a 1080 px high frame, so a board of
scale 1 is the frame's size in units (1920 × 1080 at 16:9) and a camera at the rest distance
`D` ≈ 1407 units from it, fov 42°, sees it fill the frame. Right-handed, y up; a board faces
+z at no turn. Angles are degrees, turned X then Y then Z (as `ModelPose`).

```ts
type Vec3 = [number, number, number]

interface SpacePose {
  at: Vec3 // the centre, units
  turn?: Vec3 // degrees; absent [0, 0, 0]
  scale?: number // 0.01–100; absent 1 (a board: the frame's size; an object: as tall as a board)
}

interface SpaceView {
  eye: Vec3 // the camera's place
  target: Vec3 // where it looks
  fov?: number // vertical, 10–100; absent 42
  roll?: number // degrees about the line of sight; absent: the board's up (or world up)
}

// fields a `space` stop adds to FlyThroughStop (absent: the defaults below)
interface FlyThroughStop {
  // …the existing fields…
  board?: SpacePose // where the stop's slide stands; absent: 9.2
  view?: SpaceView // the camera at rest here; absent: framing the board (9.2)
  globe?: { lat: number; lon: number; alt?: number; name?: string } // a stop over the globe (9.5)
  shape?: BoardShape // the board's card (10.1, Board shapes); absent 'none': no card, as before
}

interface SpaceObject {
  id: string
  src?: string // a GLB data URL (as a model fly-through's), or…
  body?: SpaceBody // …a built-in body (9.5); exactly one of the two
  bounds?: { center: Vec3; radius: number } // a GLB's, read with glbBounds
  name?: string
  pose: SpacePose // at the first stop
  poses?: Record<string, SpacePose & { motion?: FlyThroughMotion }> // by stop id: its pose there and how it travels there; absent: the previous stop's
  spin?: number // degrees a second about its own y (a turning globe); absent 0
  orbit?: boolean // a body: draw its orbit about the fly-through's Sun (9.5); absent false
}

type SpaceBody =
  | 'sun'
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'moon'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'

interface SpaceEnvironment {
  field?: LightField // the light field, drawn with the space camera (as a road's)
  theme?: string // a road theme id instead of `field` (`fly-through/road/themes.ts`)
  sky?: 'day' | 'dusk' | 'night' | 'space' // a sky dome; absent: none (the page fill shows)
  fog?: { color?: string; near: number; far: number } | null // units from the camera
  stars?: number // 0–1 density of a seeded star sphere; absent 0
  clouds?: {
    kind: 'puffs' | 'particles'
    count?: number
    spread?: Vec3
    at?: Vec3
    color?: string
  }[] // at most 8 volumes
  light?: { sun?: Vec3; intensity?: number } // the key light's direction; absent: from the camera's upper left
}

interface SpaceFlyThrough extends FlyThroughBase {
  kind: 'space'
  objects?: SpaceObject[] // at most 24, GLBs at most 30 MB in all
  environment?: SpaceEnvironment
  show?: 'all' | 'ahead' | 'fade' // which boards show besides the current one (9.3); absent 'all'
  follow?: number // 0–30: the most the camera turns towards its direction of travel in flight; absent 0
}
```

- **Board shapes** (owner, 2026-11-28): a space board has no card unless its stop sets `shape`
  (`rounded`, `rect` or `circle`): then the space layer draws a white card of that shape
  (10.1, Board shapes) where the board stands, behind its slide, in every live mode, and a
  still at a stop draws that stop's card (mid-move stills draw no cards in Alpha, as they
  draw no other boards); `none` draws none and an unknown name draws rounded.
- **Fields every 3D fly-through needs are here now** (owner, 2026-11-27): later work (a 3D
  decoration element, lights, more bodies) adds fields; none changes meaning. No `.glad`
  minor bump: `flyThrough` was added in schema 6 minor 0, still unreleased.
- **Unknown values are preserved** inside `space` (format decision, 2026-11-27): an unknown
  `sky`, `body`, `show`, cloud `kind` or motion is kept as written and drawn as its default
  (no sky, an empty object, `all`, `puffs`, `straight`); a malformed number is clamped or
  dropped as elsewhere in `sanitizeFlyThrough`. (The other kinds keep their rule.)
- **The file.** `sanitizeFlyThrough` cleans a space fly-through with `sanitizeSpace`
  (`fly-through/space/sanitize.ts`, string tests only): GLBs follow the 3D model element's rules,
  `field` goes through `sanitizeField`, `poses` and stop entries of stops that are no longer
  stops are dropped (`pruneFlyThrough`), ids are unique. The JSON Schema describes it. Templates:
  `tools/fly-through-check.ts` as for the other kinds.

### 9.2 Defaults

- **Boards.** A stop without `board` stands `3000` units (the road's gap) past the previous
  stop's board along that board's −z (its "forward"), turned as it is; the first stands at the
  origin. So a fresh space is a straight road of boards, and moving one board moves the boards
  after it that have no place of their own.
- **Views.** A stop without `view` frames its board: `target` its centre, `eye` the centre plus
  `D × scale` along its normal, fov 42°, roll the board's: at rest the slide's content fills
  the frame exactly, as on a road. A stop with `view` and a board out of it is legal (a stop
  that looks at the globe; the slide's elements stand in front of it as always).
- **Moves:** duration 1800 ms, ease `glide`; `gap` is unused (the track's `at` is the path's
  length to the stop, 9.3).

### 9.3 The camera and the planes (`fly-through/space/path.ts`, `planes.ts`, pure)

- **Path.** The eyes and targets of the stops are two Hermite curves with Catmull-Rom
  tangents over the path's length (`at[i]` is the summed distance between eyes; a road's own
  gaps when mapped, 9.8), so the path is smooth through every stop and stops at each; the
  progress along a move is `t − a` (already eased, 2.1). The fov interpolates linearly, the
  roll by the shortest angle. `follow > 0` turns the camera towards the direction of travel,
  at most `follow` degrees, eased to none at each stop by `sin(π u)` (the road's yaw, 3.3).
- **Globe flights** (9.5): between two stops over the same globe the eye travels a great
  circle at the stops' altitudes, raised in the middle by `0.4 × angle × radius` at most
  `1.5 × radius`, looking down at the surface: never through the planet.
- **Planes (Slides).** Each board's slide is laid out with `matrix3d` (the view and the
  projection of a frame with `perspective: height / (2 tan(fov / 2))`), its `transform-origin`
  the frame's centre, `backface-visibility: hidden`, nearer in front. `show`:
  - `all`: every board in front of the camera and within 40 000 units shows, fading over the
    last fifth of that; the leaving and arriving boards always show;
  - `ahead`: a road's rule (3.3: up to three ahead, a passed one fades before the camera
    reaches it);
  - `fade`: the boards do not move in the world; the leaving slide fades out over the first
    40 % of the move and the arriving one in over the last 40 % (the model's rule, 2.4).
- **Generic parts shared with `canvas`.** `fly-through/view.ts` (on `@gladoffice/scene3d-core/mat4`, the pure 4 × 4 helpers PowerPoint 3D already used: compose a pose,
  look-at, invert, multiply, perspective from fov, `cssMatrix3d`) and `fly-through/faces.ts` (the
  road's faces, moved there with `slide-faces.ts`: `setFlyThroughFaces`, `onFlyThroughFaces`) are the shared
  module agreed with the `canvas` lead through the coordinator; the driver, `playFlyThroughMove`,
  the site runtime and the export plumbing are already shared (2.1, 2.4, 5).

### 9.4 Drawing (`fly-through/space/index.ts`, `paint.ts`, `webgl.ts`)

- **Two layers in one frame**, back to front: the light field canvas (when the environment has
  `field` or `theme`; drawn by `lightfield/draw.ts` with the space camera, through the road's
  `themeField`), then one WebGL canvas (`space/webgl.ts`, three.js and its GLTFLoader) for the
  sky, stars, clouds, fog and objects, only when the fly-through has any of them (`spaceNeedsGl`,
  `space/needs.ts`). **three.js loads only for a fly-through that needs WebGL**: the kind takes its
  WebGL part from the host (`setSpaceGl`: the editor imports it on use, `fly-through-space-3d.js`
  bundles it); a fly-through of boards and a light field draws without it.
- **Objects** are posed per stop (`space/motion.ts`, `objectPoseAt`); between stops
  `straight`, `spin`, `bounce` and `burst` as a model's (3.2, its quaternion helpers reused;
  the bounce arcs up by 0.35 × 1080 units); burst moves the meshes with the model's
  `partsOf`/`burstParts`. An object of scale 1 is as tall as a board: its bounding sphere
  1080 units across, centred on `at`. `spin` turns an object by the driver's clock (a second
  a stop), so a still is repeatable.
- **Environment.** `sky`: a gradient dome with a sun disc (`day`, `dusk`), dark with a band
  of faint stars (`night`), black (`space`). `stars`: seeded points on a far sphere.
  `clouds`: seeded soft sprites (a procedural noise texture, no picture files) in a box the
  camera can fly through, fading near the camera so it never meets a hard edge; `puffs` are
  large and layered (volumetric-looking), `particles` small and many. `fog`: three's linear
  fog, also on the boards' faces in edit mode. All seeded by the fly-through's `seed`.
- **Edit mode** draws the boards of the other stops as pictures (`setFlyThroughFaces`, the road's
  billboards in 3.3 generalised): those `show` would show at that view, at most 6 (light: 2).
- **Stills.** The light field and the WebGL scene at t (drawn once off the page), PNG. They
  need a canvas, so the CLI without the browser bridge leaves them out with a notice, as for a
  road (5). The other boards are not in a still in Alpha (the slides' own stills are drawn
  over it).
- **Light mode** (2.6): device pixel ratio 1, a third of the stars and cloud sprites, no
  bloom in the field, `burst` as `straight`, at most the next board.
- **Reduced motion:** cuts; `spin` stands.

### 9.5 Built-in bodies

- **Earth** (`body: 'earth'`): a sphere of radius `540 × scale` units (an object of scale 1 is
  a board tall), the NASA Blue Marble colour map (public domain), a night-lights map (NASA
  Black Marble, public domain) on the dark side, a thin atmosphere rim (a shader, no
  picture); **Moon**: NASA's CGI Moon Kit colour map (LRO, public domain).
- **Sun** (`body: 'sun'`): an emissive sphere drawn by a shader (a warm white disc, darker
  towards its limb, a faint seeded granulation) with a soft glow around it, no picture. It is
  the scene's light: when the fly-through has a Sun body and no `light.sun`, the key light is a
  point light at the Sun's centre with no fall-off, so every body is lit from where the Sun
  stands and its night side stays dark (the fill light is 0.15 in space); with `light.sun` the
  light is directional as before.
- **The planets** (owner, 2026-11-28): `mercury`, `venus`, `mars`, `jupiter`, `saturn`,
  `uranus`, `neptune`, each a unit sphere like Earth's. Mercury (MESSENGER MDIS basemap, USGS,
  greyscale), Mars (Viking MDIM 2.1 colorized mosaic, USGS) and Jupiter (Cassini's cylindrical
  map, NASA/JPL/SSI PIA07782) have public-domain maps. Venus (its cloud tops), Saturn, Uranus
  and Neptune are drawn procedurally (`fly-through/space/bodies/procedural.ts`, pure and seeded: a
  colour per latitude band, the band edges waved by longitude, fine streaks; no picture
  files): Venus a pale yellow-white haze with faint chevrons, Saturn pale butterscotch bands,
  Uranus an almost plain cyan with a brighter pole, Neptune deep blue bands and a dark spot.
  Venus, Earth, Uranus and Neptune have an atmosphere rim, Mars a faint one; a rim is lit
  only on the day side.
- **Rings.** Saturn's rings (C, B, the Cassini division, A with the Encke gap; 1.24–2.27
  radii) and Uranus's faint narrow rings (1.64–2.0 radii) lie in the body's equator, drawn by
  a shader from a radial profile (no picture). The planet's shadow falls on the rings and the
  rings' shadow on the planet (both computed in the shaders from the Sun's place, no shadow
  maps); seen from the unlit side the rings are dimmer.
- **Tilt and spin** are the pose's: `turn` tilts the axis (Earth 23.4°, Saturn 26.7°,
  Uranus 97.8°…) and `spin` turns the body about its own tilted axis.
- **Orbits.** A body with `orbit: true` and a Sun body in the fly-through has its orbit drawn: a thin
  faint circle about the Sun's centre through the body's centre at the first stop, in the
  plane through the Sun–body line that is nearest the horizontal (so a body above or below
  the Sun's level gets a slightly inclined orbit). The line is never fogged.
  `fly-through/space/orbit.ts` (pure) gives the points; the ops' space object takes `orbit` too.
- **Framing a body.** A stop frames a body with its `view` (eye and target); the template
  author or the ops set it. No new control in Alpha.
- **The pictures** are WebP, 2048 × 1024 (Earth's light map 1024 × 512), built into the app as lazy
  assets (`fly-through/space/bodies/`) served from our own origin, loaded only when a body shows,
  written into an export's `assets/` with the runtime; no third-party request. Each file is
  recorded in `ASSET-MODIFICATIONS.md` (source URL, licence, resize and conversion). Never
  CC-BY maps. The CLI's design page has no app origin: its bundle inlines the maps as data URLs
  (`packages/cli/design-page.mjs`, `bodyMaps`), so CLI and MCP videos, pictures and exports
  show the bodies with their maps. Acceptance: `inlines the space bodies’ maps as data URLs, so
a CLI video shows the planets` (`packages/cli/tests/design-page-maps.test.ts`).
- **City stops.** A stop's `globe` puts the camera over the first Earth at `lat`, `lon`,
  `alt` units above the surface (absent `0.6 × radius`), looking at the point, north up.
  `name` is the label the ops and the panel show. The city table (`packages/geo/src/cities.ts`,
  about 320 capitals and large cities: English name, aliases, lat, lon; data from public
  domain sources) is used by the panel's search and the ops, never by a runtime. The
  document keeps the stable English `name`; the panel lists, searches and shows a city by
  its name in the interface language (a set of its own, `packages/geo/src/city-names/`, one
  `<lang>.ts` per language, English name → local name, loaded with the panel through
  `lazyStrings`; English has no table), and the search ranks with
  `@gladoffice/i18n/search-rank` over the local name, the English name and the aliases.
  The ops take the English name or an alias. Acceptance: `in zh the picker finds a city by
its local name, shows it so, and the document keeps the English name` (`sections.test.ts`,
  also ru and ar), `searchCities` by a local name (`packages/geo/tests/city-names.test.ts`).
- **Places on the globe** (owner decision, 2026-11-28). Besides the cities the same search
  finds **countries and regions** (about 230, from Natural Earth admin-0, public domain), the
  **seven continents** (Africa, Antarctica, Asia, Europe, North America, Oceania, South
  America) and the **four oceans** (Pacific, Atlantic, Indian, Arctic). Each result shows its
  type after its name: `Paris · City`, `France · Country or region`, `Europe · Continent`,
  `Pacific Ocean · Ocean` (the type label is always "Country or region", never "Country").
  Picking a place sets `lat`, `lon` and `alt`: the centre of its extent and the altitude at
  which the whole territory just fits the frame (16:9 at the space's field of view, a 15 %
  margin; at least 0.01 and at most 2.5 Earth radii; a city keeps the default altitude).
  Positioning only: no borders or outlines are drawn. The table (`fly-through/space/places.ts`:
  English name, type, lat, lon, altitude as a share of the Earth's radius, aliases) is our
  own, computed at dev time from each territory's extent (its largest piece and the land
  within 2,500 km of it, so a country's far overseas parts do not widen the view); the
  continents' and oceans' extents are set by hand. It loads with the Globe stop panel and the
  ops, never in a first open or a runtime. Names: "Mainland China", "Hong Kong", "Macau" and
  "Taiwan" are four entries of their own (their Simplified Chinese names are the owner's, checked in `place-names/index.test.ts`); the rest use neutral
  standard short names. The local names are a set of their own like the cities'
  (`fly-through/space/place-names/<lang>.ts`, English name → local name, through `lazyStrings`;
  English has no table). The document keeps the English `name`. The ops' `city` takes a
  place too (a city first when a city and a place share a name) and writes the place's
  altitude for the Earth's size at that stop. Acceptance: `searchPlaces finds a country, a
continent and an ocean and gives each its type`, `a place's altitude frames its extent: a
larger territory sits higher`, `the four owner-named entries exist with their exact names`
  (`places.test.ts`), `picking a country fills lat, lon and alt and the result shows its
type` (`sections.test.ts`), `the city op takes a country and writes its altitude`
  (`fly-through-ops.test.ts`), and every language names every place (`place-names/index.test.ts`).

### 9.6 The editor (Fly-through mode, `components/fly-through/space/`)

- **The view.** In Fly-through mode the canvas shows the world from an **orbit view** (drag to
  orbit, wheel to zoom, Shift+drag to pan) with every board as its slide's picture and the
  camera's path as a line through the stops; **View from stop** shows the current stop's view
  (as the show sees it at rest). The ribbon (4.1) and the transition chip work as for the
  other kinds (duration, ease and, on a stop that moves an object, its motion).
- **Gizmos** (`@gladoffice/scene3d-core/view/gizmo`, move, rotate, scale): on the current
  board (sets the stop's `board`), on a selected object (sets its pose at the current stop),
  and on the camera (sets `view`; **Frame the board** clears it). One undo step a drag.
- **The camera gizmo** (owner, 2026-11-29, Alpha; `components/fly-through/space/orbit.ts`
  and `OrbitView.svelte`). Each stop's camera shows in the orbit view as its marker (the
  frustum lines from its eye). A click on a marker (within 6 px of its lines) selects that
  stop's camera and goes to that stop, as a click on a board does; the selection follows
  the current stop, and Escape or a click on empty space clears it. The gizmo sits at the
  eye, turned as the camera looks (its −z the line of sight, its +y the camera's up):
  **Move** moves the eye and the look-at point together; **Turn** turns the camera about
  its eye, the look-at point keeping its distance, a turn about the line of sight setting
  `roll` (relative to the stop's own board's up, else world up, as 9.1 reads it); **Resize**
  is not offered for a camera (the tool row shows Move and Turn, and R does nothing). While
  the drag runs the stop's marker follows it; the release writes the stop's whole `view`
  (eye, target, the fov it had, roll) through `setFlyThroughStop`, as the Camera numbers do,
  one undo step; a stop over the globe or a camera stop takes a `view` the same way, and
  Frame the board clears it. As with the numbers, a stop without a board of its own then
  stands its board where the new view frames it (9.2). It works for every stop, a camera stop (11.2) included. No new
  control and no new string: the tool row reuses Move and Turn. Keyboard: the Camera numbers
  (eye, look at, field of view) and Frame the board edit the same `view` and are the
  keyboard path (accessibility.md, Reachable); in the focused orbit view W and E pick the
  tool and Escape clears the selection, as for a board, and Ctrl+Z and Ctrl+Y (⌘ on a Mac)
  reach the editor's undo and redo there, whatever is selected. Acceptance (`orbit.test.ts`): `the
camera gizmo stands at the eye and looks down the view, roll included`, `a moved camera
keeps its line of sight: eye and target move together, one undo step`, `a turned camera
keeps its eye and distance and writes its roll`; E2E (`e2e/web/slides-fly-through.spec.ts`):
  `the camera gizmo moves a stop's camera in the orbit view, and undo puts it back` (it finds
  the marker by the orbit view's `data-orbit-camera`, the current stop's eye in CSS px from the
  view's top left, written at each frame; absent when the eye is behind the orbit camera).
- **Panel:** a **map** (a top-down view of the world, x across and z down the panel, each
  board a numbered dot with a tick for the way it faces, the current one marked, and the
  camera's path through the eyes; dragging a dot moves that board in x and z, one undo step a
  drag; a focused dot takes the arrow keys, 100 units a press, Shift five times), Board (x,
  y, z, turn x, y, z and scale numbers; **Default place** clears the stop's `board`), Camera
  (**Frame the board** clears `view`; eye, look at and field of view numbers, the first edit
  writing the framing view with the change; Set from view with the orbit view), **Show other
  slides** (`show` all, or fade when off), Objects (Add from the model library, Add Earth, Add
  Moon, Add Sun and, in the same row, an **Add planet** menu (a native select of Mercury …
  Neptune), one of each body; each body's row shows its name; per object: pose here, Same as previous, motion; Remove), Environment (sky,
  fog, stars, clouds, scenery theme), Globe stop (a city search, or latitude and longitude).
  Phase 1 ships the map, Board, Camera numbers, Show other slides and the scenery theme.
- **The kind chooser** (4.1) offers 3D space with a still preview; choosing it sets a space
  with `theme: 'night'`, and a fresh space shows the boards as a straight road (9.2).

### 9.7 Outputs and ops

As for the other kinds (5, 6), with these specifics:

- **Present, presenter view, the audience window:** 2.4 with the space's planes.
- **Websites:** the camera follows `scrollT` (2.5). In the scene, each section is the content
  of its 3D board and is placed by the space's planes at that camera, with or without WebGL.
  With `slides: 'flat'` the sections stay in flow; with `slides: 'canvas'` they follow the 2D
  canvas's boards. The objects, environment and bodies still draw in both scenery modes (14.2).
- **PNG, JPEG, PDF, print, SVG:** each stop's still behind its slide's elements.
- **PowerPoint:** each slide's still as its background and a `fade` transition (a single
  `model`-like object Morph is not mapped in Alpha); the export notice
  (`flyThroughPptxLosses`) names the camera flight between the boards, and only when the fly-through
  uses them the 3D objects' moves (poses per stop or a spin), the sky, stars and clouds in
  motion, and the flights over the globe. Acceptance (`fly-through/pptx.test.ts`):
  `the PowerPoint notice names what the fly-through loses, per kind`.
- **HTML and website export:** `js/fly-through-space.js` (no three.js; boards and the light field,
  ≤ 40 KiB Brotli) when the fly-through needs no WebGL, else `js/fly-through-space-3d.js` (≤ 220 KiB,
  three.js inlined; coordinator-approved 2026-11-27: the model's 200 KiB plus the space's
  camera, environment and bodies, written only for a space that needs WebGL), never both
  (`flyThroughRuntime`, `space/needs.ts`); the bodies' maps the fly-through uses under `assets/space-*`
  (inlined in a single file) and their addresses in the fly-through data (`FlyThroughData.assets`). One
  self-contained file each, as 5 says. A Morph mapping of the objects to PowerPoint is later
  work.
- **Video export:** frame by frame as 5 says (the kind's `still` at each frame's t).
- **Ops** (6): `setFlyThrough` takes `kind: 'space'`, `environment?`, `show?`, `follow?`;
  `setFlyThroughStop` takes `board?`, `view?`, `globe?` (or `city`: a name from the city table,
  turned into `globe`); `addFlyThroughItem`/`setFlyThroughItem`/`removeFlyThroughItem` take a space object
  (`src` or `body`, `pose`, and `poses` by stop with `motion`). `design read` shows boards,
  views, objects and the environment. The guide's fly-through topic gets a space recipe.
- **Budgets:** nothing of `fly-through/space/` in a first open (7); `fly-through/space/sanitize.ts` is the
  reader's.

### 9.8 Road and model through the space engine

After 9.1–9.7: `fly-through/space/from-road.ts` and `from-model.ts` map a road or model fly-through to a
space at load (pure; the file stays a road or model).

- **The road** (done): its billboards become boards at `[bend × width, rise, −at[i]]`
  with `show: 'ahead'` (the road's billboard rule), `follow: 8`, the stops' places along the
  way the road's own `at` (`rememberSpace(track, flyThrough, at)`), its `theme`/`field` the
  environment. The road's camera (`cameraAt`) and planes (`roadPlanes`) are the space's
  (`fly-through/road/space.ts`); the road's own path and planes code is deleted. The road keeps its
  own picture of the scenery, sky, band and edit-mode billboards on the road's surface
  (`road/paint.ts`, which the space's light field shares), so its look is unchanged; the
  planes of an exported or presented road now carry their perspective themselves (the show's
  and the video's container perspective is gone). Checked before the switch: at every t the
  space's planes project each plane's corners where the road's did and the scenery's camera
  is the road's (commit f855cbd08e).
- **The model** (done): `spaceOfModel` makes it a space of one object (its GLB and bounds)
  seen at every stop from the 3D model's fixed camera (the eye at the origin looking down −z,
  fov 30°), its key light the sun from (1, 2, 3), `show: 'fade'`. Its live view
  (`fly-through/model/live.ts`, the show and Page mode's posing) is the space's WebGL part drawing
  that object at the pose the model's own motion gives (`poseAt`, unchanged: positions on the
  frame, the screen-space bounce and squash), turned into a world pose by `worldPose` in
  thousandths of a metre, so the object's matrix is exactly the 3D model's (`poseMatrix`;
  `space/from-model.test.ts`); the model's own three.js scene code is deleted, its burst parts
  moved to `space/burst.ts`. Posters, the PowerPoint Morph mapping and the Page-mode gizmo
  stay the model's.

Their look stays: the six road and model templates' frames (at rest and at quarter, half and
three quarters of each move) are compared before and after with the visual-diff harness,
and their runtimes stay within their budgets (`fly-through-road.js` ≤ 40 KiB, `fly-through-model.js` ≤
200 KiB). Their PowerPoint export keeps its mapping.

### 9.9 Acceptance

`fly-through/space/*.test.ts` unless named:

- `a space stop without a board stands 3000 units ahead of the previous board`
- `a stop without a view frames its board: at rest the board fills the frame`
- `the camera path is smooth through the stops and stops at each`
- `follow turns the camera towards its travel and eases to none at each stop`
- `a globe flight follows a great circle above the surface`
- `planes show every board in front within range (all), the road's (ahead) and the model's (fade)`
- `sanitizeSpace clamps numbers, drops stray poses and keeps unknown values`
- `a space fly-through saves to .glad and opens with its boards, views, objects and environment`
- `a space of boards and a light field draws without three.js`
- `objects travel to their pose per stop: straight, spin, bounce and burst`
- `the environment is seeded: the same flyThrough draws the same stars and clouds`
- `a city stop puts the camera over its latitude and longitude`
- `the body pictures load from our own origin and are written into the export`
- `the planets without a public-domain map are painted procedurally, seeded and banded by latitude` (`bodies/procedural.test.ts`)
- `a planet is a lit sphere; Saturn and Uranus carry rings in their equator` (`bodies/bodies.test.ts`)
- `an orbit is a circle about the Sun through the body, in the plane nearest the horizontal` (`orbit.test.ts`)
- `sanitizeSpace keeps an object's orbit flag`
- `the space runtime is fly-through-space.js without WebGL and fly-through-space-3d.js with it` (`tools/tests/check-web-build-lazy.test.mjs`)
- `both space website runtimes link the board helper within their existing budgets` (`tools/tests/check-web-build-lazy.test.mjs`)
- `a space with show 'all' holds every visible section at its own plane` (`fly-through/site/runtime.test.ts`)
- `a tall section on a phone rests before its space camera and board move together` (`fly-through/site/runtime.test.ts`)
- `space ops set boards, views, objects, the environment and city stops, one undo step each` (`agent/fly-through-ops.test.ts`)
- `a road maps to a space whose planes and camera equal the road's` (`from-road.test.ts`)
- `a model maps to a space whose object poses equal the model's` (`from-model.test.ts`)
- E2E (`e2e/web/slides-fly-through.spec.ts`): `a 3D space deck flies to the next board in Present and exports to HTML`, `a globe deck flies over its cities in Present`
- Visual diff (`e2e/web/visual-diff.spec.ts`): `road and model templates look the same through the space engine`

## 10. Canvas (`canvas`)

Owner decision, 2026-11-27 (Alpha): a Prezi-like fly-through kind. Every slide (deck) or section
(website page) is a **board** placed anywhere on one big plane, at any place, turn and size;
**decorations** (ordinary elements: shapes, pictures, text, SVG assets) lie anywhere on the
plane between them, each optionally raised above it. Going to the next stop the camera pans,
zooms and turns to frame the next board. Optional **depth**: the plane under a CSS
perspective, tilting gently in flight, raised decorations with soft shadows and parallax.
All CSS 2D and 3D transforms: no WebGL, no three.js. Code: `fly-through/canvas/` (the kind),
`components/fly-through/canvas/` (Fly-through mode); types in `types-fly-through-canvas.ts`, re-exported by
`types-fly-through.ts`. UI name **2D canvas**.

### 10.1 The model

The plane's **units** are the road's (3.3): one unit is one pixel of a 1080 px high frame,
so the plane looks the same at any frame size (`unitPx = height / 1080` CSS px a unit). A board
of scale 1 is the frame's size (1920 × 1080 units at 16:9). x runs right, y down, turns are
degrees clockwise (as elements').

```ts
interface CanvasBoard {
  x: number // the board's centre on the plane, units
  y: number
  rotation?: number // degrees, -180 … 180; absent 0
  scale?: number // of the frame's size, 0.05–20; absent 1
  fill?: string // this board's card colour (CSS); absent: the fly-through's `card.fill`
  shape?: BoardShape // absent: 'rounded' (the fly-through's `card`)
}

type BoardShape = 'rounded' | 'rect' | 'circle' | 'none' // a name: an unknown one is kept and drawn 'rounded'

interface CanvasDecoration {
  element: Element // an ordinary element (types.ts), its x, y, width, height and rotation in plane units
  lift?: number // units above the plane, 0–1000; absent 0
}

interface CanvasFlyThrough extends FlyThroughBase {
  kind: 'canvas'
  boards?: Record<string, CanvasBoard> // by stop id; absent: 10.2
  decorations?: CanvasDecoration[] // at most 200, drawn in order (a higher lift in front)
  plane?: string // the plane's colour (CSS); absent '#eeeae3'
  card?: { fill?: string; radius?: number; shadow?: boolean } | null // the boards' cards; null: none (the slides float on the plane); absent: white, radius 24 units, a soft shadow
  depth?: { tilt?: number } | null // absent or null: flat; tilt: the most the plane leans in flight, 0–20°, absent 10
  tiltAtRest?: boolean // with depth: the plane keeps leaning by `tilt` at rest too (templates and AI only); absent false
}
```

- **Unknown values are preserved** (format decision, 2026-11-27): unknown fields of a canvas
  fly-through, a board, `card` or `depth` are kept as written; a malformed number is clamped or
  dropped as elsewhere in `sanitizeFlyThrough`. No `.glad` minor bump (`flyThrough` is new in schema 6
  minor 0, unreleased).
- **The file.** `sanitizeCanvas` (`fly-through/canvas/sanitize.ts`, string tests only): boards of
  stops that are not stops are dropped (and on saving, `pruneFlyThrough`); a decoration is kept
  only when its element has an id, a type and a box, element ids unique; the `.glad` reader
  then drops a decoration whose element fails its element check (`elementProblem`) and
  cleans the rest as page elements; a colour (`safeColor`) is at most 64 characters and a colour
  the editors read (`parseColor`, `@gladoffice/ui/color`: hex, `rgb()`/`rgba()` and `hsl()`/`hsla()`
  of numbers and percentages, a CSS name) or `transparent`; anything else is dropped when the file is
  read. Acceptance: `safeColor takes a hex, rgb(), hsl() or named colour and nothing else`
  (`canvas/sanitize.test.ts`), `a hostile state colour is reset when the file is read, not only
escaped later` (`fixed/sanitize.test.ts`).
  The JSON Schema describes it (a decoration's element is the schema's element). Templates:
  `tools/fly-through-check.ts` as for the other kinds.
- Slides keep their own fill in the file, but on a canvas deck the board's card is what
  shows (`fill` per board): the plane covers the frame, as a strip's sky does.
- **Board shapes** (owner, 2026-11-28; `fly-through/board-shape.ts`, shared with space): a board's
  `shape` overrides the global `card` for that board (`card: null` hides only the boards
  that set no shape). `rounded` is today's card (the `card` radius); `rect` has square
  corners; `circle` is the circle through the frame's corners (diameter the frame's
  diagonal × scale, centred on the board), so the slide, unchanged and unscaled, is the
  rectangle inscribed in the circle: what the slide shows at rest is exactly what Page mode
  edits, and the circle shows round the slide whenever the camera is farther out (in flight,
  the overview map, a scrolled website); `none` draws no card: the board only says what
  the camera frames (to zoom into part of a picture lying on the plane). The camera, the
  planes and the track ignore the shape. Every output draws the shape: the live layer, the
  stills (so PNG, PDF, video and the website's stills), the website runtime, the PowerPoint
  plane picture. Acceptance (`fly-through/canvas/paint.test.ts`, `fly-through/space/layer.test.ts`):
  `a board's shape overrides the card: rounded, rect, circle through the frame's corners and none`,
  `a space board draws a card only when its stop sets a shape`.

### 10.2 Defaults and the track

- **Boards.** A stop without `boards[id]` lies `1350` units (1.25 frame heights) below the
  previous stop's board, at the same x, turn 0, scale 1; the first at the frame's own place
  (`x = width / 2`, `y = 540`, in units). So a fresh canvas is a column of boards, and
  `flyThroughTrack` keeps `at` as the index (as a model's: `gap` is unused).
- **Moves:** duration 1500 ms, ease `glide`.

### 10.3 The camera (`fly-through/canvas/camera.ts`, pure)

- **At rest at stop i** the camera frames board i: its centre the board's centre, its turn
  the board's, its zoom `1 / scale`; the board fills the frame exactly.
- **Between stops a and b** (`u = t − a`, already eased, 2.1): the centre interpolates
  linearly, the turn by the shortest angle, the zoom geometrically, with a **zoom-out bump**
  that shows both boards in flight: `zoom(u) = za^(1−u) · zb^u / (1 + k · sin(π u))`,
  `k = min(3, 0.7 · d · zg / width)`, `d` the distance between the two centres, `zg` the
  geometric mean of the two zooms. A jump of several stops passes over the boards between
  (the driver crosses their indices).
- **Depth** (`depth` set, not the light mode): the plane is drawn under a perspective of
  `D = 2 × frame height` from the frame's centre. In flight it leans: `rotateX(tilt · s)` and
  `rotateY(0.5 · tilt · s · dir)`, `s = sin(π u)`, `dir` the sign of the move's horizontal
  direction on the screen (it leans into the move), so it **settles flat at every stop** and a
  slide at rest reads square. With `tiltAtRest` (no UI: templates and AI) it rests at
  `rotateX(tilt)` and leans `rotateX(tilt · (1 + 0.5 s))` in flight. A decoration with `lift` stands `lift × zoom × unitPx` towards
  the camera (`translateZ`), so it moves faster than the plane (parallax) at rest too, and
  casts a soft shadow (`drop-shadow`, offset and blur growing with its lift).
- **Where a node is.** Every board, card, decoration and slide plane is a box laid out about
  the frame's centre by one CSS transform (`canvasTransform`):
  `[perspective(D) rotateX() rotateY()] translate3d(x, y, z) rotate() scale()`, the leading
  part only while the plane leans. The same function feeds the live layer, the planes, the
  stills (projected to a 2D matrix through the box's corners, as the video draws turned
  planes) and the video.

### 10.4 Drawing (`fly-through/canvas/layer.ts`, `still.ts`)

- **The layer** (DOM, small, no canvas): the plane's colour, then each board's card (its fill,
  radius and shadow; in stop order), then the decorations (a higher lift later), each a box
  with its transform. A decoration's picture is SVG markup made from its element by
  `pageToSvg` (`fly-through/canvas/art.ts`, editor side, given to the kind with `setCanvasArt` as
  the model's poster refresh is: never in the runtime); the exported runtime reads the same
  markup from the fly-through data (`FlyThroughData.art`, by element id). The markup goes into the DOM as
  inline SVG (the page's fonts apply), its ids prefixed per decoration, through `trustedHtml`
  (architecture.md, Trusted Types) as every HTML sink. It is document data, outside content when
  the file is someone else's: the reader keeps a decoration's or a fixed camera object's element
  only when it passes `elementProblem` and resets its colours, fonts and picture addresses as a
  page element's; `pageToSvg` escapes every text, colour, font name and address it writes, the
  id prefixes keep only `[\w-]`. Acceptance (`fly-through/layer-markup.test.ts`): `a canvas
decoration's text, picture and colours add no live markup`, `a fixed camera object's looks and
state colours add no live markup`. The HTML and website
  export carries the decorations' fonts with the pages' own (`decorationPages`, `fly-through/edit.ts`,
  into the same font collection). Acceptance (`fonts/embed.test.ts`): `a decoration in a font no
page text uses gets its @font-face in the website export`.
- **Edit mode** also draws the other boards' slides as pictures on their cards (the host's
  slide faces, as a road's billboards), so the canvas shows where the neighbours lie.
- **Stills** are SVG made without a canvas (the CLI makes them too): the same nodes with each
  transform as a 2D matrix, decorations nested, the decorations' fonts embedded when the art
  hook gives them. Cached by the fly-through, the stops, t and size for the session.
- **Planes** (`canvasPlanes`, Slides): every board whose box meets the frame (with a 10 %
  margin), at most six, opacity 1, the stop nearest `t` in front; at rest only the current
  one, untransformed.
- **The light mode** (phones, thumbnails): no lean, no shadows (lift parallax stays); edit
  mode draws no neighbours' pictures.
- **Reduced motion:** a cut (2.4), as every kind.

### 10.5 Websites

The stops are the page's sections (2.5). The backdrop draws the plane; at rest section i lies
over board i's card, which fills the viewport. A viewport of another size than the design sees
the plane at its own `unitPx` (by its height), while every board's card is the viewport's
own size × its scale, so it still covers the viewport at rest (a phone's tall card, a wide
desktop's wide one). The runtime: `js/fly-through-canvas.js`, at most **8 KiB** (Brotli).

### 10.6 Outputs

| Output                                    | The canvas                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Present, presenter, HTML                  | the move (2.4, 5) with the slides laid out by `canvasPlanes`                                                                                                                                                                                                                                                                                                                                                                                                                |
| PNG, JPEG, PDF, print, SVG                | each slide's stop as a still behind its elements (5)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Video                                     | as 5: the still at the frame's t under the planes (the lean drawn flat, as other 3-D turns)                                                                                                                                                                                                                                                                                                                                                                                 |
| PowerPoint (`fly-through/canvas/pptx.ts`) | the plane's colour as each slide's background, and the whole plane (cards and decorations, without lift) as one SVG picture named `!!canvas-plane`, first on every slide, placed and turned by that slide's camera, with **Morph** as the transition: PowerPoint pans, zooms and turns it between slides; each board's slide as its own picture over it on the other slides (11.4, `!!canvas-face-<stop id>`). The notice (5) names the lean and the lift when depth is on. |

### 10.7 AI, the CLI and MCP

The fly-through ops (6) take the canvas:

| Op                     | Canvas fields                                                                                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setFlyThrough`        | `kind: 'canvas'`, `plane?`, `card?`, `depth?`; the boards and decorations are kept while the kind stays                                                                                |
| `setFlyThroughStop`    | `board?` (`{ x, y, rotation?, scale?, fill?, shape? }`, `null` clears it: the default place), with `duration?`, `ease?`                                                                |
| `arrangeBoards`        | `stops` (two or more stop ids), `mode` (`align`, `distribute`, `circle`), `align?` (`left`, `centerH`, `right`, `top`, `centerV`, `bottom`), `axis?` (`h`, `v`), `center?` (a stop id) | arranges the boards (10.8, Arranging boards), one undo step |
| `addFlyThroughItem`    | `element` (an element, as `addElement` takes it), `lift?`; its id is the element's (one is made when absent)                                                                           |
| `setFlyThroughItem`    | `id`, `element?` (fields merged into the decoration's element: x, y, width, height, rotation, text, fill…), `lift?`                                                                    |
| `removeFlyThroughItem` | `id`                                                                                                                                                                                   |

`design read` lists the boards (place, turn, scale) and the decorations (type, box, lift).

### 10.8 The editor (Fly-through mode)

- **The kind chooser** offers 2D canvas (with a still preview); it sets a canvas with the
  defaults, every board in its default place.
- **The overview map** takes the canvas's place in Fly-through mode: the whole plane fitted to the
  view (wheel and pinch zoom, drag on empty plane pans), the boards with their slides' pictures
  and numbers, and the decorations. As on the design canvas: drag a board or decoration to
  move it, its corner handle scales (a board keeps its shape), its round handle turns it
  (Shift: 15° steps), arrow keys nudge (Shift: ten times), Delete removes a decoration; one
  undo step per gesture. Clicking a board selects it and makes its slide the current slide
  (Done edits it in Page mode).
- **The side panel:** add a decoration (Shape, Text, Picture from a file), centred on the
  current board; **Move the selected elements onto the plane** (a deck: the slide's selected
  elements become decorations where they stand on its board, so anything Insert or the
  libraries put on a slide, an SVG asset included, can lie on the plane; one undo step); the
  selected decoration's lift, a text decoration's text, and Remove; **Slight depth** on or
  off. The plane colour, the cards, the tilt and `tiltAtRest` have no UI in Alpha
  (templates and AI set them).
- The ribbon's markers are evenly spaced (as a model's); the transition chip sets duration
  and ease.
- **Board shape** (owner, 2026-11-28): the board panel (the selected board's section of the
  side panel) has one **Shape** choice: Rounded, Rectangle, Circle, None (`shape`, one undo
  step). The same choice shows in the space panel's Board section.
- **Arranging boards** (owner, 2026-11-28; `fly-through/canvas/arrange.ts`, pure). Shift+click on the
  overview map adds a board to the selection or takes it out (the selection is the map's,
  never saved). With two or more boards selected, the panel shows the design editor's Align
  (left, centre, right, top, middle, bottom) and Distribute (horizontally, vertically)
  commands and one more beside them, **Arrange in a circle**; each is one undo step:
  - align and distribute act on the boards' boxes on the plane (each the board's frame ×
    its scale, turned boxes by their bounds), by the design editor's own `alignElements` and
    `distributeElements` run over those boxes (to the box round the selection; distribute
    needs three), and move only the boards' centres;
  - **in a circle**: the boards are spaced evenly on a circle round the centre of their box,
    starting at the top and going clockwise in stop order; the radius is the least that keeps
    neighbours from overlapping (adjacent centres at least the larger of two boards'
    diagonals apart, plus 10 %) and no less than the box's half diagonal. When one board is
    clearly the largest (its scale at least 1.5 times every other's), or `center` names one,
    that board stays at the centre and the others orbit it, the radius also clearing its
    diagonal.
  - Acceptance (`fly-through/canvas/arrange.test.ts`): `aligning boards moves their boxes as the
design editor aligns elements`, `distributing three boards spaces their boxes evenly`,
    `arranging in a circle spaces the boards from the top clockwise without overlap`, `the
clearly largest board stays at the centre and the others orbit it`; (`agent/fly-through-ops.test.ts`)
    `arrangeBoards aligns, distributes and circles the boards in one undo step`;
    (`components/fly-through/canvas/Panel.test.ts`) `with two boards selected the panel offers align,
distribute and arrange in a circle`.

### 10.9 Acceptance

Engine (`fly-through/canvas/*.test.ts`):

- `a board without a place lies below the previous one, and the first fills the frame`
- `at rest the camera frames the board: centre, turn and zoom`
- `in flight the camera zooms out to show both boards and settles at the next`
- `the plane leans only in flight and settles flat at the stop`
- `a lifted decoration moves faster than the plane`
- `planes show the boards in view, the current one in front, untransformed at rest`
- `a canvas still is SVG made without a canvas`
- `sanitizeCanvas keeps unknown fields, drops stray boards and decorations whose element fails the reader's check`
- `a canvas deck exports to pptx with the plane picture placed by each slide's camera and Morph` (`fly-through/canvas/pptx.test.ts`)
- `the canvas runtime stays within 8 KiB` (`tools/tests/check-web-build-lazy.test.mjs`)

Editor (`components/fly-through/canvas/*.test.ts`): `the overview map moves, turns and scales a
board in one undo step`, `adding a decoration puts it on the plane in view`.

E2E: `a canvas deck plays in Present: the camera frames the next board`
(`e2e/web/canvas-fly-through.spec.ts`), `an exported canvas website follows the scroll`
(`e2e/web/canvas-site-fly-through.spec.ts`, with the website template on its own branch).
Templates: `presentation-spare-cuff-repair-tag`, `presentation-brindlewash-penny-ferry` and
`website-common-rafter`.

## 11. Every kind: jumps, camera stops, zoom reveal, boards in view

Owner decisions, 2026-11-28 (Alpha). Shared by every kind; a kind adds only what it says
here. A sixth kind (`fixed`, being built on its own branch) hooks in as 11.1 says.

### 11.1 Jumps

A **jump** is a move of more than one stop: a slide number typed and Enter, Home, End, a
link (to a chosen slide or a slide step, editors/design-editing.md, Slide links), a board
clicked (11.4), Last Viewed, a zoom. Every jump plays a real move; going back plays it in
reverse (time reversed, as 2.1). Decks without a fly-through keep their page transition; websites
and videos are continuous already and do not change. Reduced motion cuts, as every move.

- **Two ways, by kind** (`jumpWay(kind)`, `fly-through/driver.ts`):
  - **direct** (`model`, `space`, `fixed`): the camera goes straight from the leaving stop's
    state to the arriving one's, past nothing between. The host plays the jump on the
    track's **jump view** (`jumpTrack(track, from, to)`, `fly-through/track.ts`: the same stops,
    `jump: { from, to }`), so the driver still runs from `from` to `to` and every plane keeps
    its stop index; a kind reads the move it is in with `span(track, t)` (`fly-through/kind.ts`:
    `{ a, b, u }`, on a jump view `a = from`, `b = to`, `u = (t − from) / (to − from)`),
    and the layer gets the jump as `draw(t, moving, jump)`. The model: the leaving pose to the
    arriving pose by the arriving stop's motion, the turn by the shortest slerp, the slides
    cross-fading (`model` planes). The space: the eye and the target straight between the two
    stops' views, with a **rise**: the eye backs away from what it looks at and up by
    `min(0.35 · d, 8 · D) · sin(π u)` (`d` the distance between the two eyes, `D` the rest
    distance; half of it up), so a long jump sees the world on its way; the fov and roll as
    a move's; two city stops over the same globe fly its great circle (9.3); the objects
    travel from their pose at the leaving stop to the arriving one's; the light field's
    travel goes straight between the two places. A `fixed` kind tweens its state straight
    from `from` to `to` by `u` (its draw and planes read `span`).
  - **in sequence** (`strip`, `road`, `canvas`): the camera passes every stop between, as one
    run: the strip's hero walks and jumps every item on the way, the road drives along the
    road, the canvas passes over the boards between (10.3, a zoom-out bump on each segment).
    The driver crosses the stops' indices; nothing of the kind changes.
- **Time** (`moveDuration`, `moveT`): a jump never lasts longer than **2.5 s**
  (`JUMP_MAX`). Direct, and the canvas: one move of the arriving stop's duration × 1.6, at
  most 2.5 s, eased by its ease (the canvas's rule of 10.3 kept). Strip and road: the moves
  on the way keep their order and their shares: the run lasts the sum of their durations,
  at most 2.5 s (each move compressed by the same factor), its progress eased once by the
  arriving stop's ease (it leaves and arrives smoothly and does not stop at the stops between)
  and spent over the moves in proportion to their own durations.
- **Where:** the show (`FlyThroughShow.move`), the presenter view and the audience window, Preview
  transition, and an exported deck's runtime (`gladoffice:slide`) all go through
  `playFlyThroughMove`, which picks the jump view and the time; nothing else plays moves.
- **Keys** stay PowerPoint's (design-slide-tools.md, Slide show): a number and Enter, Home
  and End, the wheel; they and links already go through the show's one `go`, so every one of
  them jumps with the fly-through. No new key.
- **For the `fixed` kind** (its branch): add `'fixed'` to `DIRECT_JUMP` in `fly-through/driver.ts`
  (or nothing, it is already listed by name); read the move with `span(track, t)` in
  `draw` and `planes` instead of `between` and `t − a`; nothing else.

### 11.2 Camera stops

A **camera stop** is a stop with no board of its own, only a framing of the camera: back to
the overview between topics (without a copy of a board), a detail of a picture or a
decoration, a pause that frames two topics. Data: `FlyThroughStop.camera?: true`.

- **In the deck** a camera stop is a slide like any other (in the rail, the sorter, the
  ribbon, hidden or not, reordered, linked to, a number to type), made with no content of its
  own; its thumbnail is the fly-through's still at its stop (2.3) with the boards in view (11.4). Whatever the author still puts
  on it shows over the fly-through, as any slide's content.
- **Canvas:** the stop's `boards[id]` is the camera's frame (its place, turn and size), and
  nothing is drawn for it: no card, no plane, no picture in the map but a dashed frame. A
  camera stop without a frame frames the **overview**: the box of every other board (their
  turned corners), 5 % margin, turn 0. Boards after it that have no place of their own lie
  below the last board, not below the camera stop (10.2). PowerPoint: its slide is the
  plane picture under its camera with Morph, as every slide's (10.6).
- **Space:** the stop's `view` is the camera; no board stands for it and no plane shows. A
  camera stop without a view frames the overview: looking at the centre of every other
  board, from above its front (the eye along `(0, 0.5, 1)`, normalised) at the distance that
  fits the farthest board's corner in the fov. A camera stop with a `globe` is a city stop
  without a board. Boards after it without a place stand ahead of the last board.
- **Strip, model, road:** the flag changes nothing; a slide with no content is already a
  camera stop there (the strip's hero walks to it, the model takes its pose, the road stops
  before an empty billboard).
- **Websites:** a section with no content is a scroll stop; nothing else. **Video:** a scene
  with no content. **Phone stills, PNG, PDF:** the fly-through's still at the stop.
- **The editor** (canvas, Fly-through mode): the overview map's **Add camera stop here** adds a
  slide after the current one, with no content (no layout placeholders), as a camera stop
  whose frame is what the map shows (one undo step); the map draws it as a dashed frame the
  board handles move, scale and turn (one undo step a drag). The 3D space (owner, 2026-11-28):
  the panel's **Add camera stop here** (the same words) adds the same empty slide as a camera
  stop whose `view` is the editor's view (the orbit view, else the current stop's), one undo
  step; the orbit view draws no board for a camera stop, only its camera's marker, which the
  camera gizmo moves, and the panel's map has no dot for it (its Board section is hidden). The
  ops: `setFlyThroughStop` takes `camera` (`true`, or `null` to clear). Acceptance
  (`components/fly-through/space/Panel.test.ts`): `Add camera stop here adds an empty slide seeing
the editor view, one undo step`.

### 11.3 Zoom reveal

A per-stop option: `FlyThroughStop.reveal?: true`. With it, that stop's slide content is hidden
while the camera is far from the stop and fades in as the camera comes to it, driven by the
camera's place, never by a clock. The `setFlyThroughStop` op takes `reveal: true`, or
`reveal: null` to clear it.

- **What reveals:** every element of the slide (a website: of the section) except those that
  stay: by default an element whose `role` is `title` or `heading`, or whose `placeholder` is
  `title`, `heading` or `heading2`, stays visible; an element's own `reveal` (`true`: it
  reveals; `false`: it stays) overrides the default (the ops' `setElement` takes it; no UI in
  Alpha). The fill and the fly-through itself always show.
  **Groups** are looked into (owner report, 2026-11-28: the website showcase templates wrap a
  section's content in a group, and the whole section faded, heading included): a group
  without a `reveal` of its own that holds, at any depth, an element that stays is not faded
  as a unit; its children are judged one by one by these same rules, and the group's own
  opacity is left as it is. A group that holds nothing that stays fades whole, as before; a
  group's own `reveal` settles all it holds (`true`: all of it reveals; `false`: all of it
  stays); a group that is itself a title or heading by role stays whole. One function,
  `revealing(elements)` (`fly-through/reveal.ts`), names the elements that fade, and the page
  draw (`revealPage`), the website's and deck's runtime data, the video's frames and the
  PowerPoint fades all take them from it, so they agree. PowerPoint animates a group as
  one shape and cannot fade part of it, so there a group that holds something that stays is
  left whole (no fade is written for it).
- **How much** (`revealAt(track, t, i)`, `fly-through/reveal.ts`, pure): with `d` the camera's
  distance to stop i in the driver's own units (`|t − i|`: the driver is the camera's place
  along its path in every kind, so in a canvas or a space it is the zoom and the distance, on
  a road or a strip the approach), the content shows `1 − smoothstep(0.1, 0.5, d)`: whole
  within a tenth of a move of the stop, gone from half a move away. In a direct jump (11.1)
  `d` is measured on the jump (`1 − u` for the arriving stop, `u` for the leaving one) and
  a stop between is far (0). A revealing element's opacity is its own × that.
- **Where:** the show's planes (`FlyThroughPlanes`, a page drawn through `revealPage(page, r)`),
  so the overview of a camera stop shows the other boards' titles and the rest fades in as
  the camera arrives; at rest on its own stop a slide is whole. The editor's canvas and
  Fly-through mode show everything (the author edits it). **Website:** the runtime sets each
  revealing element's opacity from the scroll's `t` (the export marks them
  `data-fly-through-reveal` with their own opacity); reduced motion: whole once the section is in
  view. **Video:** the export and the preview (2.7) follow the frame's `t` (the moving slides drawn as their kept part and
  their revealing part at `r`). **Phone stills, PNG, PDF, print, thumbnails:** whole.
  **PowerPoint:** each revealing element of a slide whose stop reveals gets an entrance
  **Fade** "With Previous" first in the slide's timeline (an element that already has an
  entrance effect keeps its own).
- **UI:** one checkbox, **Zoom reveal**, in Fly-through mode's side panel under the kind's own
  panel, for the current stop (every kind, every stop, the first included: the transition
  chip belongs to the move arriving at a stop, so the first stop has none). One undo step.
- **Gallery:** a template with a stop that reveals has the `fly-through-reveal` look (Zoom
  reveal) in the gallery's Looks filter, derived when the catalogue is indexed (shell.md,
  Gallery filters › Looks; owner decision, 2026-11-29).

### 11.4 Boards in view

- **At rest the show lays out the other stops' planes in view** (`planes(track, i)` without
  stop i itself), not only during a move: on a canvas at every stop (a detail board lying on
  an overview board shows on it), on the other kinds at a camera stop (a space's boards in a
  row would otherwise show through the slide at rest). So a camera stop's overview shows the
  boards' slides (with zoom reveal, their titles).
- **A click on one of them flies there** (a jump, 11.1) when the current slide has no element
  under the pointer; a click elsewhere moves on as before (a click on the current slide
  advances). **Previous** (←, Page Up, P, Backspace, the wheel up) then comes back along the
  boards visited by clicks, one at a time; any other move forgets that path. Escape still
  ends the show (PowerPoint's). No overview key in Alpha.

### 11.5 Acceptance

`fly-through/*.test.ts` unless named:

- `setFlyThroughStop sets and clears camera and reveal` (`agent/fly-through-ops.test.ts`)
- `a direct jump goes straight from the leaving stop to the arriving one in at most 2.5 s` (`driver.test.ts`, `play.test.ts`)
- **The pictures show them too** (owner, 2026-11-28): a slide's still at rest (thumbnails,
  PNG, JPEG, PDF, print, SVG, the presenter's next slide, a non-canvas kind's PowerPoint
  background) is the kind's still with the same boards in view drawn over it, each as its
  slide's picture (`slideFace`, `fly-through/slide-faces.ts`, its own fill and background
  picture left out) placed by its plane's transform flattened to a 2-D matrix (`planeMatrix`,
  as the video export draws planes), at the plane's opacity, nearer in front, with zoom reveal
  as the show draws them at rest (a revealing stop's board shows only what stays). The rule
  is the show's (`restPlanes(kind, track, i)`, shared by the show and the stills): a canvas at
  every stop, the other kinds at a camera stop. The still is one SVG (the kind's still as an
  `<image>`, the faces as `<image>`s), cached with the slides' pictures it holds. Where no
  slide can be drawn (the CLI in Node) the kind's still alone, as before. This slide-picture
  compositing does not apply to a website's still; the live website's sections are laid out
  separately as 2.5 describes.
- **PowerPoint, canvas** (10.6): each board's slide is one picture named
  `!!canvas-face-<stop id>` (the same picture on every slide, so Morph pairs it), placed and
  turned by that slide's camera as the plane picture is, over the plane picture and under
  the slide's own elements, on every slide but the board's own (there its own elements are
  the slide; Morph fades the picture out as they come in). A board of a revealing stop is
  pictured with only what stays. A camera stop has no picture.
- `a strip or road jump plays the moves on the way in order, compressed to at most 2.5 s, and back in reverse` (`driver.test.ts`)
- `a canvas jump passes over the boards between in one move at most 1.6 times the arriving duration` (`driver.test.ts`)
- `a model jump slerps the shortest way from the leaving pose to the arriving one` (`model/motion.test.ts`)
- `a space jump flies straight between the two views and rises on a long one` (`space/camera.test.ts`)
- `a space jump moves the objects from the leaving pose to the arriving one` (`space/motion.test.ts`)
- `a jump in the show plays one move on the jump view` (`components/show/FlyThroughShow.test.ts`)
- `a canvas camera stop draws no card, frames its box, and frames the overview without one` (`canvas/camera.test.ts`)
- `boards after a camera stop lie below the last board` (`canvas/camera.test.ts`)
- `a space camera stop shows no board and frames the overview without a view` (`space/camera.test.ts`)
- `Add camera stop here adds an empty slide framed as the map shows, one undo step` (`components/fly-through/canvas/Panel.test.ts`)
- `zoom reveal hides a stop's content far from it and shows it whole at the stop; titles stay` (`reveal.test.ts`)
- `zoom reveal measures a direct jump on the jump` (`reveal.test.ts`)
- `zoom reveal looks into a group: what stays in it stays and the rest fades, a group without one fades whole, a group's own reveal settles it` (`reveal.test.ts`)
- `the show draws the other boards in view at rest, revealing by the camera` (`components/show/FlyThroughShow.test.ts`)
- `a click on another board in the show flies there and Previous comes back` (`dialogs/PresentMode.controls.test.ts`)
- `a revealing element gets a fade entrance in PowerPoint` (`pptx.test.ts`)
- `an exported website reveals a stop's content with the scroll` (`site/runtime.test.ts`)
- `an exported website lists a wrapped section's revealing elements through the group` (`site/export.test.ts`)
- `a video's zoom reveal fades a wrapped body, not the title beside it` (`export/video/fly-through.test.ts`)
- `a group that holds a title is left whole by the PowerPoint reveal fade` (`pptx.test.ts`)
- `the Zoom reveal checkbox sets the stop's reveal in one undo step` (`components/fly-through/fly-through-mode.test.ts`)
- E2E (`e2e/web/slides-fly-through.spec.ts`, Chromium): `typing a slide number on a fly-through deck flies there`, `a canvas camera stop shows the overview and a click flies to a board`
- `a still at rest draws the boards in view as their slides' pictures, revealing as the show does` (`still.test.ts`)
- `a camera stop's thumbnail shows the boards' slides; a website's still is the kind's alone` (`shot.test.ts`)
- `a canvas deck in PowerPoint pictures every board's slide on the other slides, paired by Morph` (`canvas/pptx.test.ts`)

## 12. Background layers

Owner decision, 2026-11-28 (Alpha): every fly-through kind can have full-bleed **background
layers** behind (and in front of) its content, each at a **depth** that sets how much it moves
with the camera, so a flight shows depth. This generalises the platformer's five fixed
layers (3.1): its themes are presets that fill these layers. Code: `fly-through/layers/` (pure but
`dom.ts`), `components/fly-through/layers/` (the panel). Layers and decorations stay separate
things: decorations (10.1) are objects placed on the plane, layers are full-bleed backgrounds.

### 12.1 The model

```ts
interface FlyThroughBackLayer {
  // its content, exactly one of:
  src?: string // a picture: a PNG, JPEG or WebP data URL (uploaded, or a library picture inlined)
  asset?: string // an SVG of the asset library: an id in the fly-through's `assets`
  colors?: string[] // one colour, or 2–4 for a gradient from the top of the frame to its bottom
  pieces?: { assets: string[]; every: number; height?: number; lift: [number, number] }
  // ^ a theme's piece set: ids in `assets`, about one piece per `every` px across, scattered
  //   from the fly-through's seed; `height` a share of the frame's height (pixel art at its scale);
  //   `lift` the range of a piece's bottom above the aligned edge, shares of the frame's height
  depth?: number // 0 = farthest, fixed like the sky; 1 = moves with the content; about 1.5 = foreground. 0–2; absent 0
  repeat?: 'x' | 'y' | 'both' | 'none' // a picture's tiling; absent 'x'
  align?: 'bottom' | 'top' | 'center' // the edge a picture or the pieces stand on; absent 'bottom'
  height?: number // a picture's height, a share of the frame's height, 0.02–4; absent 1 (`none`: covering the frame)
  lift?: number // a picture's shift up from its edge, a share of the frame's height, -1 … 1; absent 0
  mirror?: boolean // every other copy mirrored, so copies meet without a seam
  opacity?: number // 0–1; absent 1
  drift?: number // the Fixed camera's slow drift, a share of the frame's width a second, -1 … 1; absent 0
  name?: string // what the panel calls it (a preset's or a picture's name), at most 256 characters
}
```

- **On every kind** (`FlyThroughBase.layers`, at most 12, back to front); their SVGs live in the
  fly-through's `assets`, which every kind now has (the strip's moved there; the same gate,
  `safeFlyThroughSvg`, 2 MB in all).
- **Sky only on the road, standing only on the 3D model** (owner direction, 2026-11-29, after
  two road templates showed a road and a platformer mixed; the 3D model's rule a coordinator
  decision of the same day, reversible): the kinds never mix, so layers must not bring a second
  world into a kind that draws its own. The road draws its sky, horizon and ground in perspective
  (3.3); a full-bleed landscape cut-out covers its ground, and a billboard (depth above 0) seen by
  its turning camera is drawn sheared, a tilted band across the frame. So on `road` a layer is
  allowed only when it is a **sky layer** (`isSkyLayer`, `fly-through/layers/fit.ts`, pure): it
  stands (depth 0, absent counts), it has no theme pieces, and it is either colours (a sky
  gradient) or a picture hung from the frame's top (`align: 'top'`, `repeat` `x` or `none`)
  whose bottom stays in the upper half, above the road's horizon at rest (`height − lift ≤
0.5`): stars, a moon, a planet, far clouds, a far skyline drawn in the upper half. The 3D
  object draws only its object and has no world of its own, and its camera never moves, so a
  backdrop cannot make a second world there: on `model` a layer is allowed when it is a
  **standing layer** (`isStandingLayer`): depth 0, no theme pieces, colours or a picture, ground
  included (a static backdrop, no parallax). **The 3D space takes standing layers too**
  (coordinator, 2026-11-29, from the video audit: on a space with the Starry sky preset the
  landscape billboards skewed strongly as the camera turned, the road band's cause): a space
  draws its own world (its field, sky, bodies and boards) and its camera turns freely, so a
  layer there is a standing backdrop or nothing. So every kind of the space engine (road,
  3D model, 3D space) draws its layers standing, and no layer is a billboard any more.
  `layerFits(kind, layer)` says which rule a kind takes (every other kind: any layer). A layer that does not fit is not drawn on that kind (live,
  stills, video, export): the file keeps it (unknown values are preserved, below; choosing
  another kind shows it again). Enforcement, the KISS one: `setFlyThrough` refuses `layers` or a
  `preset` with a layer that does not fit a road, a 3D model or a 3D space (12.7); the templates' validator
  refuses such a template (`tools/fly-through-check.ts`, run by `validate.mjs`); the `.glad`
  reader keeps such a layer and the kind leaves it out, as it does every layer it cannot draw.
  The editor offers on those three kinds only what fits (12.5).
- **The file.** `cleanLayers` (`fly-through/layers/sanitize.ts`, string tests only): numbers
  clamped into their ranges; a `src` that is not a PNG, JPEG or WebP data URL is dropped, an
  `asset` or a piece not in `assets` is dropped; colours follow `safeColor` (10.1). **Unknown values are preserved** (format decision,
  2026-11-27): an unknown `repeat` or `align` name is kept and drawn as its default, unknown
  fields of a layer are kept as written, and a layer with none of the four contents is kept
  verbatim and not drawn. The JSON Schema describes it. Templates: `tools/fly-through-check.ts`.
- **Minimal:** a fly-through without `layers` draws no background layers: the other kinds as
  before; a platformer then shows its lane over the page fill (choosing a theme fills the
  layers, 3.1, and the three platformer templates carry theirs).
- **Gallery:** a template with a layer that draws (one with a picture, an asset, colours or
  pieces, a theme's included) has the `fly-through-layers` look (Background layers) in the
  gallery's Looks filter, derived when the catalogue is indexed (shell.md, Gallery filters ›
  Looks; owner decision, 2026-11-29).

### 12.2 Where a layer is (`fly-through/layers/place.ts`, pure)

A layer is laid out once in **layer space**: the frame at the first stop at rest (`W × H`
px, y down). A picture is `height × H` tall (its width by its aspect; pixel art at whole
multiples of the fly-through's pixel scale, absent 4), its edge on the aligned edge (bottom:
the frame's bottom, in a strip the ground line; top: the frame's top; center: the frame's
middle) moved up by `lift × H`, repeated across (`x`), down (`y`), both, or once (`none`,
centred; without `height` it covers the frame, as a backdrop). Colours fill the layer, the
gradient from the frame's top to its bottom and its end colours beyond. Pieces stand with
their bottoms `lift` above the aligned edge, across. Tiles and pieces are made over the
**coverage**: what the frame can show of the layer over the whole track (the frame mapped
back through the layer's matrix at every stop and halfway between, plus a tenth), so nothing
ends in view.

Each kind gives the layer's **matrix at t**, a 2D affine map from layer space to the frame:

- **Platformer:** `translate(−d × camX, 0)` (camX 0 at the first stop), the old layer shifts.
- **2D canvas:** with `c` the camera's centre, `z` its zoom and `r` its turn, and `c0`,
  `z0`, `r0` the first stop's: scale `s = (z / z0)^d`, turned by `−d × (r − r0)`, moved by
  `−d × (c − c0) × unitPx × z0 × s` (turned into the screen), about the frame's centre. So a
  far layer barely changes, depth 1 moves exactly with the plane, a near one pans and zooms
  more. The plane's lean (10.3, depth) applies to the layers as to the plane: the layers' box
  is under the same `perspective() rotateX() rotateY()`.
- **3D space, road, 3D model (the space engine):** their layers stand (12.1): each is laid
  out over the frame (`standingLayers`) and drawn with the identity matrix at every t, the
  backdrop under the field, whatever the camera does. (Until 2026-11-29 a deeper layer was a
  billboard in front of the first stop's eye; a turning camera skewed it.)
- **Fixed camera** (`fixed`, its own branch): the layers stand; a layer with `drift` slides
  sideways by `drift × W` a second (`driftMatrix(layer, seconds, frame, period)`, the hook
  that kind calls with its own clock) and wraps at **its own period**, the distance after which
  the layer looks as it did, so the wrap is never seen, however long the show runs
  (`PlacedLayer.period`, set by `placeLayers` for a layer with `drift`): a repeating picture
  (`repeat` `x` or `both`) has its tile's width, twice that with `mirror` (the copies
  alternate); a picture drawn once (`none` with a `height`, or `y`) the frame's width plus its
  own, so it has left on one side when its copy comes in on the other; scattered pieces the
  frame's width (one scatter, made over one period and repeated). A layer with no such period
  (a colour, a picture covering the frame) stands. Its tiles, copies and pieces are made over
  `[0, period + W]`, so no offset shows an edge. The offset is the distance modulo the period,
  so it stays in `[0, period)` and as exact after hours as at the start.
- **The light mode** (2.6; phones, thumbnails) and **reduced motion:** every layer stands
  (its matrix at the first stop), so a phone draws them once; reduced motion cuts as the kind
  does.
- **Lift and depth share one mapping** (`fly-through/layers/depth.ts`): a canvas decoration lifted
  by `lift` units moves (under depth, 10.3) as a layer of depth `depthOfLift(lift) =
2160 / (2160 − lift)` (2160 units the canvas perspective, twice the frame's height), and
  `liftOfDepth` is its inverse; the panel's slider and the decorations' lift read the same
  function, so a layer and a decoration at one depth show the same parallax.

### 12.3 Drawing (`fly-through/layers/svg.ts`, `dom.ts`)

- **SVG**, every picture an `<image>` (pixel art `image-rendering: pixelated`), the strip's
  own piece markup reused (`fly-through/strip/render.ts`). One `<g>` per layer with its matrix.
- **Order:** the layers of depth 1 or less behind the kind's content, in their order; deeper
  ones in front of it, in their order. Platformer: behind and in front of the lane (3.1).
  Canvas: over the plane's colour and under the cards, and over the decorations. Space
  engine: the standing layers over the light field (whose sky and background
  the backdrop replaces when there is a depth-0 layer; on a road with a landscape theme, the
  landscape's sky (its gradient and sun) is left out the same way, its mountains, clouds and ground drawn over
  the layers) and under the 3D scene (whose sky dome is left out while there are layers).
  Everything is
  under the slides, as every fly-through layer is (2.3).
- **The live layer** writes each `<g>`'s matrix on every draw; nothing is laid out again.
- **Stills:** the strip's and the canvas's SVG stills include the layers; the space engine's
  (the road's and the space's) PNG stills draw them on the still's canvas through the same
  matrices. The light field clears the canvas it draws on, so under a backdrop it is drawn on a
  canvas of its own and laid over it: the still shows the backdrop where the live layer does
  (the video export draws every frame from the still).
  Acceptance (`fly-through/space/backdrop-still.test.ts`): `a road still keeps its backdrop
under the light field`, `a space still keeps its backdrop under the light field`.
- **Loaded only with layers** (coordinator, 2026-11-28: budgets, lazy first): the kinds take
  the layers' code (`fly-through/layers/part.ts`: layout, SVG, DOM, 2D drawing, the scroll rules)
  from a tiny hook (`fly-through/layers/hook.ts`); without it a kind draws no layers. The editor
  registers it with the kinds (`loadFlyThroughKind`, and the PowerPoint export of a fly-through with
  layers). An exported page writes it as its own runtime, `js/fly-through-layers.js` (≤ 8 KiB
  Brotli; inlined in a single file), only when its fly-through has layers, and runs it before its
  kind's runtime, which finds it on the global object; so a runtime of a fly-through without layers
  carries none of it. The platformer always has layers and carries its code itself.
  Acceptance (`fly-through/site/export.test.ts`): `the layers runtime is written only for a fly-through
with layers, before its kind`.

### 12.4 Presets (`fly-through/layers/presets.ts`, data)

A preset fills several layers at once (it replaces the layers there were) and copies the SVGs
they draw into `assets`. Alpha's: **Snow mountains**, **Meadow**, **City**, **Starry sky**
(each a sky gradient and the asset library's `layer-back`, `layer-mid` and `layer-front`
landscape of that subject in `flat-cut`, at depths 0, 0.2, 0.5 and 1.3), and the
Platformer's themes **Meadow (pixel)**, **Cave**, **Park**, **Toytown**: each theme's sky (0),
backdrop (0), far band (0.15), mid band (0.45), its far and mid pieces (0.15, 0.45) and its
front pieces (1.25), with the theme's own heights and lifts. The theme's lane pieces (its
`near` scatter, kept off steps and gaps) stay the strip's (3.1). The three platformer
templates are migrated to layers and keep their look (rendered before and after).
All eight ST1 strip themes become `platformer-<id>` presets. Four additional flat-cut winter landscapes take their winter skies and layered SVGs from: `winter-forest` (`nature-winter-forest`), `alpine-ridge` (`nature-alpine-ridge`), `ski-jump` (`nature-ski-jump`) and `snowy-village` (`buildings-snowy-village`). The existing Snow mountains preset stays unchanged.
ST2 adds automatic `platformer-pool`, `platformer-gym` and `platformer-beach` presets and uses the existing landscape recipe for three flat-cut sets: `swimming-pool` (`buildings-swimming-pool`), `gymnasium` (`buildings-gymnasium`), and `beach` (`nature-beach`). Each landscape draws only its own three bands at the existing depths and has its own sky. Existing presets are unchanged.
Open-water surf pairs the rounded `platformer-surf-sea` with the flat-cut `open-water-surf` landscape: a sky gradient and only the three mirrored `nature-open-water` bands. The reworked `platformer-pool` inherits its front water band; the separate flat-cut `swimming-pool` landscape does not change. **Lunar surface** (`lunar`) is a landscape, not a strip theme: a static Moon backdrop. In order it draws black sky, tiled stars, one Earth at the top, a distant grey horizon, cratered regolith and near rocks, with no scattered pieces, all six at depth 0 (they stand, whatever the camera does). Every layer standing, it fits the kinds that take standing layers (12.1): a 3D model (`model`), a platformer (`strip`), a canvas, a 3D space and a fixed camera, and the editor offers it there. A road (`road`) takes only sky layers, so it is not offered there (the horizon, regolith and rocks are ground; the sky and the Earth alone would fit).
Acceptance (`fly-through/layers/presets.test.ts`): `a platformer theme's preset draws its old
layers at their old factors`, `every preset's assets exist in the library and share one style`, and
`the swimming-pool, gymnasium and beach presets draw only their set's layers`.

### 12.5 The editor (Fly-through mode)

One **Background layers** panel (`components/fly-through/layers/Panel.svelte`), the same section in
every kind's side panel (owner-approved UI, 2026-11-28; nothing else visible):

- a row per layer, back to front: a thumbnail, a **far ↔ near** slider (depth 0–1.5), drag
  to reorder (and Alt+↑/↓ on a focused row), and remove;
- **+ Add layer**: a picture (from the asset library's search, or a file), a gradient (two
  colours) or theme pieces (a platformer theme's piece set);
- **Presets**: the list of 12.4, filling the layers.

On a road, a 3D model or a 3D space (12.1) the panel offers only what fits: no depth slider (their layers
stand), no theme pieces, a picture added at depth 0 (on a road hung from the top over the upper
half, `align: 'top'`, `height: 0.5`), and only the presets whose every layer fits the kind (on a
3D model the Lunar surface, whose layers all stand; on a road none, as every other preset of
12.4 moves; the select is hidden while none fits). A layer the kind does not draw keeps its row,
so it can be removed.

Every change is one undo step; while a slider is dragged the canvas previews the parallax
live: the fly-through is drawn at the move from the current stop to the next, at its middle,
without an undo step, and the release writes the depth (one undo step).

### 12.6 Outputs

| Output                     | The layers                                                                                                                                                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Present, presenter, HTML   | the live layer's (12.3)                                                                                                                                                                                                                                                           |
| Website                    | CSS scroll-driven: each layer's `<g>` animates on the `scroll(root block)` timeline, keyframes at each section's offset and seven between it and the next (the layer's matrix there), as the strip's lane (2.5); without scroll timelines the runtime draws them; no layout by JS |
| Phones, the light mode     | a static still: the layers stand                                                                                                                                                                                                                                                  |
| Video                      | follows t: the kind's still at each frame's t includes the layers                                                                                                                                                                                                                 |
| PNG, JPEG, PDF, print, SVG | in each stop's still                                                                                                                                                                                                                                                              |
| PowerPoint                 | flattened into each slide's background picture (the stop's still; a canvas: the plane's colour and the layers at the stop, under the Morph plane picture); the notice (5) names the layers' parallax                                                                              |

### 12.7 AI, the CLI and MCP

`setFlyThrough` takes `layers?` (the array, replacing the layers; `null` removes them) and
`preset?` (a preset id of 12.4, filling the layers and copying its assets on the CLI too). On
a road, a 3D model or a 3D space either is refused when it would give a layer that does not
fit the kind (12.1: a sky layer on a road, a standing layer on a 3D model or a 3D space), the error naming the layer.
`design read` lists the layers (content kind, depth, repeat, align). The fly-through recipes
mention them.

### 12.8 Acceptance

`fly-through/layers/*.test.ts` unless named:

- `a theme's foreground band is the last layer, drawn in front of the hero`
- `the open-water-surf preset draws only its set's layers`
- `the lunar preset is a landscape of a black sky, stars, the Earth and three grey bands, with no scattered pieces`
- `the lunar preset's layers all stand, so a 3D model is offered it and a road is not`
- `the panel offers a 3D model the lunar preset and a road no preset` (`components/fly-through/layers/Panel.test.ts`)
- `setFlyThrough takes the lunar preset on a 3D model, whose layers all stand, and refuses it on a road` (`agent/fly-through-ops.test.ts`)
- `cleanLayers clamps numbers, drops pictures and assets it cannot draw and keeps unknown values`
- `a picture layer is laid out by its height, edge, lift and repeat over the coverage`
- `a strip layer at depth d moves at d of the camera`
- `a canvas layer pans by d of the camera and scales by its zoom to the power d`
- `a decoration's lift and a layer's depth share one mapping and the same parallax`
- `a space's layers stand: the identity at every t, whatever the camera does`
- `in the light mode every layer stands`
- `the fixed camera's drift slides a layer and wraps`
- `a drifting layer's period is its tile, twice its tile mirrored, the frame plus its picture drawn once, or the frame for pieces`
- `a drifting layer stays continuous and bounded over hours of show time`
- `layers of depth one or less draw behind the content and deeper ones in front`
- `a strip's and a canvas's still include the layers` (the space engine's PNG stills draw them
  through `drawLayers`, checked in the visual pass)
- `layers ride the scroll timeline in an exported website` (`fly-through/site/scroll-css.test.ts`)
- `setFlyThrough sets layers and a preset in one undo step` (`agent/fly-through-ops.test.ts`)
- `a sky layer stands, has no pieces and is a gradient or a picture in the upper half` (`fly-through/layers/fit.test.ts`)
- `a standing layer is any gradient or picture at depth 0, ground included` (`fly-through/layers/fit.test.ts`)
- `a road draws only its sky layers, a 3D model and a 3D space only their standing layers` (`fly-through/layers/fit.test.ts`)
- `a road still draws a sky layer under its scenery and leaves out a ground layer`
  (`fly-through/space/backdrop-still.test.ts`)
- `setFlyThrough refuses a layer that does not fit a road, a 3D model or a 3D space` (`agent/fly-through-ops.test.ts`)
- `a road or 3D model template with a layer that does not fit the kind is refused`
  (`packages/templates/src/model-sources.test.ts`)
- `a road is offered the all-sky presets and a 3D model the all-standing ones` (`fly-through/layers/presets.test.ts`, `presetsFor`)
- `the panel offers a road only sky layers and a 3D model only standing ones`
  (`components/fly-through/layers/Panel.test.ts`)
- `the panel adds, reorders, removes and sets the depth of a layer, one undo step each`
  (`components/fly-through/layers/Panel.test.ts`)
- `a fly-through's layers save to .glad and open as they were` (`fly-through/glad.test.ts`)

## 13. Fixed camera (`fixed`)

Owner decision, 2026-11-28 (Alpha): a long take with a locked camera. One scene stands behind
the whole deck (or website page): a backdrop and **scene objects** (ordinary elements). Each
stop keeps a **state** per object: its place, size, turn, opacity and colour. Between two stops
the objects tween as Morph tweens a slide's shared elements (`animation/morph.ts`); the slides'
own content changes as usual, the leaving slide fading out while the arriving one fades in, as
Morph fades the elements the two slides do not share. Nothing moves the camera. Code:
`fly-through/fixed/` (the kind), `components/fly-through/fixed/` (Fly-through mode); types in
`types-fly-through-fixed.ts`, re-exported by `types-fly-through.ts`. UI name **Fixed camera** (no "2D" or
"3D": the camera does not move, so neither applies).

### 13.1 The model

Units are the canvas's (10.1): one unit is one pixel of a 1080 px high frame, so on a
1920 × 1080 deck a unit is a slide pixel. x runs right from the frame's left edge, y down from
its top, turns are degrees clockwise.

```ts
interface FixedState {
  x?: number // the object's box at this stop, units; absent: the element's own
  y?: number
  width?: number
  height?: number
  rotation?: number // degrees
  opacity?: number // 0–1
  fill?: string // a shape's fill colour (CSS); absent: the element's own
  color?: string // a text's colour (CSS); absent: the element's own
}

interface FixedObject {
  element: CanvasElement // an ordinary element: the object's look, and its state where none is set
  states?: Record<string, FixedState> // by stop id (13.2)
}

interface FixedFlyThrough extends FlyThroughBase {
  kind: 'fixed'
  backdrop?: string // the scene's colour (CSS) behind the objects; absent: none (the slides' fills show)
  objects?: FixedObject[] // at most 200, drawn in order (the first at the back)
}
```

- **Unknown values are preserved** (format decision, 2026-11-27): unknown fields of the fly-through,
  an object or a state are kept as written. No `.glad` minor bump (`flyThrough` is new in schema 6
  minor 0, unreleased; formats-final-before-alpha: no migration of our own files).
- **The file.** `sanitizeFixed` (`fly-through/fixed/sanitize.ts`, string tests only): an object is
  kept only when its element has an id, a type and a box, element ids unique; states of stops
  that are not stops are dropped (and on saving, `pruneFlyThrough`); a state's numbers are clamped
  (a box within ±1 000 000 units, a size of at least 0, opacity 0–1, a turn −3600–3600), its
  colours follow `safeColor` (10.1). The `.glad` reader then drops an object whose element
  fails its element check (`elementProblem`) and cleans the rest as page elements; the HTML
  export collects their fonts with the pages' (`decorationPages`). The JSON Schema describes
  it. Templates: `tools/fly-through-check.ts` as for the other kinds. Copies that renew the ids
  rekey the states (`rekeyFlyThrough`).

### 13.2 States and the track

- **An object's state at a stop** is the stop's own state (a key) over the element's own
  values. The first stop without a key of its own counts as a key of the element as it is. A
  stop **without** a state for the object lies **between** the nearest keys before and after
  it: the Morph tween of their two states at the stop's share of the way between them by index
  (`(i − before) / (after − before)`); after the last key, that key's state. So a slide
  inserted between two stops takes the in-between state at once, with no copy made, and
  deleting a slide keeps its neighbours' keys. Moving an element into the scene keys it at the
  current stop where it stands.
- **Moves:** duration 1500 ms, ease `glide`; `flyThroughTrack` keeps `at` as the index (as a
  canvas's: `gap` is unused).

### 13.3 The tween

One tween, Morph's (`morphTween`, `animation/morph.ts`): at progress `u` the box (x, y, width,
height), the turn and the opacity interpolate linearly from one state to the other, the
numbers Morph's own animation interpolates when it plays a slide's shared elements. Between
stops a and b, `u = t − a` (already eased, 2.1); a jump of several stops is direct (11.1): one
move from the stop it leaves to the one it arrives at, read with `span`, the layer drawing on
the jump view it is given. Acceptance: `a direct jump tweens the objects straight from the stop it
leaves to the one it arrives at` (`fly-through/fixed/scene.test.ts`).

- **Colour** is a **look**: the object's element with a state's `fill` (shape) or `color`
  (text). A colour change cross-fades the object's looks inside its box (the later look drawn
  over the earlier at the share of the way), which is the same sRGB blend as tweening the
  colour, for any element (`fixedLooks`). A stop between two keys of different colours shows
  the two looks at its share; a move blends the looks of its two stops.
- No geometry tween beyond the box: Morph moves boxes, so a shape's outline scales with its box.

### 13.4 Drawing (`fly-through/fixed/layer.ts`, `paint.ts`)

- **The layer** (DOM, small, no canvas): the backdrop's colour, then each object a box at its
  state, `transform: rotate()` about its centre and its opacity, holding its looks (each look's
  markup made by the SVG export, `pageToSvg`, given with the canvas's art hook: `setCanvasArt`,
  10.4; the exported runtime reads it from the fly-through data, `FlyThroughData.art`, by look key).
- **Stills** are SVG made without a canvas (the CLI makes them too): the same boxes and looks.
- **Planes** (`fixedPlanes`, Slides): at rest the current slide alone; in a move the leaving
  slide with opacity `1 − u` and the arriving one with `u`, untransformed, the arriving in
  front (Morph's fade of the unshared elements).
- **Background layers** (12) stand, as a 3D model's do, through the layers hook (`layersPart()`,
  12.3; nothing of them in `js/fly-through-fixed.js`): `standingLayers` (a drifting layer
  is made over its period, 12.2), the back ones over the backdrop and under the objects, the
  front ones over them (`fillLayerBoxes`). A layer with `drift` slides by `driftMatrix` on the
  layer's own clock (a `requestAnimationFrame` loop in `show` mode only, still under reduced
  motion). Stills draw them round the scene with `withStandingLayers` over the backdrop (the
  CLI, without a document, draws the scene and its backdrop alone). Acceptance (`fly-through/fixed/layer.test.ts`):
  `the background layers stand behind and in front of the objects, a drifting one on its clock`
  and `a drifting picture slides on its clock and wraps at its own period, hours on`.
- **The light mode** draws the same (nothing in it is heavy). **Phones** keep the live layer:
  the kind is not `stillsOnPhone`; its layer is a few DOM boxes.
- **Reduced motion:** a cut (2.4), as every kind.

### 13.5 Websites

The stops are the page's sections (2.5); the scene follows the scroll, so the objects scrub
between their states as the page scrolls. The design frame (`track.width × track.height`) is
scaled to the viewport's height and centred across it. The runtime: `js/fly-through-fixed.js`, at
most **8 KiB** (Brotli).

### 13.6 Outputs

| Output                                   | The fixed camera                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Present, presenter, HTML, video          | the move (2.4, 2.7, 5): the still or layer at t, the slides laid out by `fixedPlanes`                                                                                                                                                                                                                                                                                            |
| PNG, JPEG, PDF, print, SVG               | each slide's stop as a still behind its elements (5)                                                                                                                                                                                                                                                                                                                             |
| PowerPoint (`fly-through/fixed/pptx.ts`) | native shapes and Morph: every slide gets each scene object as an ordinary element at that slide's state (an in-between colour mixed, `mixColors`), first on the slide so it stands behind the slide's elements, named `!!fixed-<id>` so that PowerPoint's Morph pairs it across slides; the backdrop as the slide's fill; **Morph** with the stop's duration as the transition. |

The PowerPoint notice (5) names nothing for a fixed camera: Morph plays its moves whole.

### 13.7 AI, the CLI and MCP

The fly-through ops (6) take the fixed camera:

| Op                     | Fixed camera fields                                                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setFlyThrough`        | `kind: 'fixed'`, `backdrop?`; the objects are kept while the kind stays                                                                                                           |
| `addFlyThroughItem`    | `element` (an element, as `addElement` takes it, its box in units): a scene object; its id is the element's (one is made when absent)                                             |
| `setFlyThroughItem`    | `id`, `element?` (fields merged into the object's element), `stop` with `state` (`{ x?, y?, width?, height?, rotation?, opacity?, fill?, color? }`, `null` clears the stop's key) |
| `removeFlyThroughItem` | `id`                                                                                                                                                                              |

`design read` lists the objects (type, box) and each one's states by stop.

### 13.8 The editor (Fly-through mode)

- **The kind chooser** offers Fixed camera (with a still preview); it sets an empty scene.
- **The side panel** (`components/fly-through/fixed/Panel.svelte`): **Move the selected elements
  into the scene** (a deck: the slide's selected elements become scene objects where they
  stand, so anything Insert or the libraries put on a slide can join the scene; one undo
  step); the scene objects as a list (pick one); for the picked object **at this stop** (the
  ribbon's current marker): X, Y, Width, Height, Rotation, Opacity and, for a shape or a text,
  its colour. Each change records the object's whole state at that stop as its key (one undo
  step); **In between** clears the stop's key (13.2); **Remove from the scene** removes the
  object. The canvas shows the scene at the current stop (2.3).
- **On the canvas** (`components/fly-through/fixed/Overlay.svelte`): every shown object has a box where
  it stands at this stop, outlined under the pointer or the focus only, as a scene can hold dozens. A click picks it, as the list does, a drag moves it, and Delete removes it
  from the scene; the picked one has the canvas's own handles, to resize it (Shift and Ctrl or ⌘ as on
  the page) and to turn it, the way round it was dragged (−15° stays −15°, as the show turns from one
  stop's number to the next's). One that is transparent here takes no clicks from what it covers. The object moves with the drag, which records its state at this stop like
  the panel's numbers, one undo step for the whole drag.
- The ribbon's markers are evenly spaced (as a canvas's); the transition chip sets duration
  and ease.

### 13.9 Acceptance

Engine (`fly-through/fixed/*.test.ts`, `animation/morph.test.ts`):

- `morphTween moves the box, turn and opacity from one element to the other`
- `a stop with a key shows it, a stop between two keys lies between them, the first stop the element, after the last key that key`
- `a slide inserted between two stops takes the in-between state`
- `in a move the objects tween between the two stops' states`
- `a colour change cross-fades the object's looks at the share of the way`
- `planes cross-fade the leaving and the arriving slide, the arriving in front`
- `a fixed still is SVG made without a canvas, the objects at their states`
- `sanitizeFixed keeps unknown fields, clamps states and drops stray states and malformed objects`
- `the reader drops a scene object whose element fails its check` (`fly-through/glad.test.ts`)
- `a fixed camera deck exports to pptx with each object at its slide's state, named for Morph` (`fly-through/fixed/pptx.test.ts`)
- `the PowerPoint notice names what the fly-through loses, per kind` (`fly-through/pptx.test.ts`: nothing for a fixed camera)
- `fixed camera ops add an object, key its state at a stop and clear it` (`agent/fly-through-ops.test.ts`)
- `the fixed camera runtime stays within 8 KiB` (`tools/tests/check-web-build-lazy.test.mjs`)

Editor (`components/fly-through/fixed/Panel.test.ts`): `editing the picked object's place at a stop
records its state there in one undo step`, `moving the selected elements into the scene makes
them scene objects`, `dragging a scene object on the canvas moves, resizes and turns it there, one
undo step each`, `a move at a stop keeps the colour an earlier stop gave the object, on a page taller than
the frame too`.

E2E (Chromium): `a fixed camera deck plays in Present: the objects tween to the next stop`, `a scene
object is dragged and turned on the canvas, and undone`
(`e2e/web/fixed-fly-through.spec.ts`). Template: `presentation-eclipse-luxor-2027-fixed-g1`.

## 14. Where the slides are (`slides`)

Owner decision, 2026-11-29 (Alpha; the UX settled with the coordinator the same day): the kind
picker stays as it is and chooses the **world** (the backdrop). One new choice says where the
slides (a website: the sections) are:

| `slides`          | UI name (a website: the same words) | The slides                                                                                      |
| ----------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| absent, `'scene'` | In the scene                        | in the kind's scene, as sections 1–13 say                                                       |
| `'canvas'`        | On a 2D canvas                      | boards on a 2D canvas (10) drawn over the world, which shows through; the world is scenery only |
| `'flat'`          | Normal transitions                  | each slide changes with its own page transition (a website scrolls as usual); scenery only      |

The control is labelled **Slides** on decks, **Sections** on website pages and **Scenes** on
videos (owner, 2026-11-29; video.md, 2, Words), with the same three options.

### 14.1 The model

```ts
interface FlyThroughBase {
  // …the existing fields…
  slides?: string // 'scene' | 'canvas' | 'flat'; absent 'scene'; an unknown name is kept and drawn as 'scene'
}
// with slides 'canvas', the canvas kind's own fields (10.1) on the same fly-through, whatever its kind:
//   boards?, decorations?, card?, depth?, tiltAtRest?   (no `plane`: the world shows through)
```

- **No second fly-through.** `kind` stays the world's kind; the foreground canvas reuses the
  canvas kind's model on the same object (no field of another kind has these names). The
  stops' map is shared: a stop's `duration`, `ease`, `camera` (11.2) and `reveal` (11.3) are
  the foreground's and the world's at once. Omitting `slides` defaults to the kind's own
  scene (`a fly-through without slides draws exactly as before`); since 2.5 puts a space site's
  sections on its scene boards, an older space site that should stay in flow must set `'flat'`.
- **On a 2D canvas kind** `slides: 'canvas'` is the scene (the canvas's boards are the slides);
  the UI does not offer it there. On a strip, road, model, space or fixed kind the canvas
  fields are kept while `slides` is another value (switching back finds the boards where they
  were) and drawn only with `'canvas'`.
- **The file.** `sanitizeFlyThrough` keeps `slides` as a name (docs/format/README.md, Names
  from a growing list) and cleans the canvas fields on any kind with the canvas's own rules
  (`sanitizeCanvas`: boards of stops that are not stops dropped, decorations through the
  element check, colours through `safeColor`); `pruneFlyThrough` drops stray boards on any
  kind; `rekeyFlyThrough` rekeys them. The JSON Schema describes `slides` and lets the canvas
  fields sit on every kind. Templates: `tools/fly-through-check.ts` as before.
- **Two views of one object** (`fly-through/slides.ts`, pure, tiny, in the reader's chunk):
  `slidesOf(ft)` (`'scene' | 'canvas' | 'flat'`, the canvas kind's `'canvas'` read as `'scene'`),
  `canvasOf(ft)` (with `'canvas'`: the fly-through seen as a `CanvasFlyThrough`, `kind: 'canvas'`,
  `plane: 'transparent'`, no `layers` or `assets`, the shared `stops`; memoised per object, so
  stills cache) and `sceneryOnly(ft)` (a world behind a foreground canvas, or any kind with normal transitions).

### 14.2 The world as scenery

- `flyThroughTrack` marks the track `scenery: true` when `sceneryOnly(ft)`. A kind reads the
  flag and draws **no boards**: the road no billboards, edit-mode faces, gantry posts, start
  lights or finish banner (its course, landscape, light field and layers stay); the space no
  board cards and no edit-mode faces (objects, bodies, environment and layers stay); the canvas
  as a world under flat slides no cards and no faces (plane, decorations and layers stay, its
  camera still framing its boards' places). The strip, the model and the fixed camera have no
  boards: they draw as before. The kind's `planes` are not used with scenery.
- **The driver is shared.** The world's track times every move: `moveDuration`, `moveT` and
  `jumpWay` are the world kind's (its defaults, its jump rule, 11.1); the foreground canvas
  reads the same `t` on its own track (`flyThroughTrack(canvasOf(ft), …)`, whose `timing` is the
  world's kind, so a runtime that times the canvas alone times it the same). So the world
  moves through its track in step with the slides' stops.

### 14.3 On a 2D canvas (`slides: 'canvas'`)

- **The stack** (`fly-through/stack.ts`, DOM through the kinds only): the world's layer, then
  the canvas's layer of `canvasOf(ft)` over it in its own host, then the slides. One layer
  object draws both at `t` (`draw`, `resize`, `update`, `destroy` reach both); the planes are the
  canvas's (`canvasPlanes` on the canvas's track, whatever view the world plays). The canvas's
  plane is transparent; its cards, decorations, lean (depth) and board shapes are the canvas's.
- **Moves, jumps, links, back:** as the world's time says; the canvas camera passes over the
  boards between on a jump (its own rule, 10.3) while a direct world goes straight (11.1); back
  plays the move in reverse. **Camera stops** are the canvas's (11.2: a frame of its own, or the
  overview); **boards in view** at rest and a click on one are the canvas's (11.4, `restPlanes`
  of the canvas kind); **zoom reveal** reads the canvas's track (`revealAt(canvasTrack, t, i)`).
- **Where:** `FlyThroughBackdrop` mounts the stack for every host (Page mode, the show, the
  presenter view, the video preview); the show lays the slides out by the stack's planes.

### 14.4 Normal transitions (`slides: 'flat'`)

- **Decks (Present, the presenter view, the audience window, Preview transition):** the slide's
  own `transition` plays as on a deck without a fly-through (the Animate panel shows the
  transition picker again); at the same moment the world plays its move from the leaving
  stop to the arriving one (the world's duration and ease); no planes. A slide with no
  transition cuts while the world moves. The page fill stays under the world (2.3).
- **Websites:** the sections scroll in flow; the world follows the scroll as scenery (2.5).
  This also lets a road or space website opt out of scene boards.
- **Videos** (2.7; owner, 2026-11-29): the video driver reads the same `t` (`flyThroughDrive`).
  With `'flat'` the scene's own `transition` plays as on a video without a fly-through (the
  timeline's scene strip draws its wedge again, the Animate panel shows the picker) and the
  world moves behind it over the move's time: the transition's duration when the scene has
  one, else the stop's (at most the scene's length). With `'canvas'` the scenes are boards
  on the canvas, laid out by the canvas's planes. The preview, Play full screen and every
  frame export (MP4, WebM, GIF, APNG, animated WebP; PNG and the other stills at each scene's
  stop) composite the world under the canvas, as 14.5 says for a deck.
- **Reduced motion:** a cut, as every move.

### 14.5 Outputs

| Output                     | `canvas`                                                                                                                                                                                                                                | `flat`                                                                                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canvas, thumbnails, stills | the world's still with the canvas's still over it (one SVG: two `<image>`s, then the boards in view, 11.5), at the stop                                                                                                                 | the world's scenery still                                                                                                                                                                   |
| PNG, JPEG, PDF, print, SVG | that still behind each slide                                                                                                                                                                                                            | that still behind each slide                                                                                                                                                                |
| MP4, WebM, GIF, APNG       | every frame: the stack's still at the frame's `t` (the world's still under the canvas's, as 12.3 lays the field over its backdrop: never a transparent sky flattened to black), the slides by the canvas's planes                       | the world's still at `t`, the slides by their own transition as a deck without a fly-through exports them; the move lasts the transition's duration when the slide has one, else the stop's |
| HTML (deck)                | the world's runtime and `js/fly-through-canvas.js`; the canvas runtime registers its layer on the global object (as the layers runtime does, 12.3) and the world's runtime mounts it over its own and lays the slides out by its planes | the world's runtime alone; it lays out no slides, and the deck runtime plays each slide's transition                                                                                        |
| Website                    | During live playback, the world and foreground canvas follow the scroll in one sticky backdrop. Each section's picture moves with its board's card while the section keeps its space in the scroll flow.                                | the world's runtime alone, the sections in flow                                                                                                                                             |
| PowerPoint                 | each slide's background the stack's still at its stop; the world kind's transition mapping; the notice names the 2D canvas's camera moves                                                                                               | each slide's background the world's still; the slide's own transition                                                                                                                       |

- **Runtimes:** every byte cap of 5, 9.7, 10.5, 12.3 and 13.5 holds (`tools/check-web-build.mjs`).
  The world's runtime finds the foreground renderer on the global object. On a website it uses
  that renderer's planes to place sections in the viewport.
- **The CLI** (`convert`, `render`): as for the world's kind (5); a canvas foreground's still is
  SVG made in Node like any canvas still.

### 14.6 The editor (Fly-through mode)

- **One control:** a native select **Slides** (website: **Sections**) under the panel's heading,
  (video: **Scenes**) shown when there is a fly-through: In the scene, On a 2D canvas, Normal
  transitions; on a 2D canvas kind only In the scene and Normal transitions. One undo step
  (`setFlyThroughSlides`, `fly-through/edit.ts`: `'scene'` removes the field). The kind
  picker is unchanged.
- **On a 2D canvas:** the canvas kind's editing is reused, not copied: the overview map takes
  the canvas's place (10.8) over the world's still, and the canvas panel (boards, shapes,
  decorations, Add camera stop here, Slight depth, Arrange) shows above the world kind's own
  panel. Both edit the one fly-through: the canvas code reads `canvasOf(ft)` and writes the
  canvas fields on it. The world kind's panel stays for the scenery (theme, layers, poses).
- **Normal transitions:** the world's panel only; the Animate panel's transition picker is back.

### 14.7 AI, the CLI and MCP

- `setFlyThrough` takes `slides?` (`'scene'`, `'canvas'`, `'flat'`; `null` clears it, as
  `'scene'`) and keeps it, and the canvas fields, when the kind stays. With `slides: 'canvas'`
  the canvas fields it takes (`card?`, `depth?`, `tiltAtRest?`) apply on any kind.
- The canvas ops (10.7: `setFlyThroughStop` `board`, `arrangeBoards`, `addFlyThroughItem`
  `element`/`lift`, `setFlyThroughItem`, `removeFlyThroughItem`) act on the foreground canvas
  when `slides` is `'canvas'` and the item is a decoration (a road or a space item keeps its
  own meaning: a space object by `src`/`body`, a strip item by `role`).
- `design read` prints `slides` and, with a canvas, the boards and decorations; the
  fly-through recipes add one recipe per mode.

### 14.8 Gallery looks

`flyThroughLooks` keeps the world kind's look and adds `fly-through-canvas-foreground`
(UI name "Slides on a 2D canvas") for a template whose fly-through has `slides: 'canvas'` on a
kind that is not the canvas. Derived, never tagged (the change is additive; other looks are
untouched).

### 14.9 Templates

- `website-brakefield-push-house-g39404`: its road on `slides: 'flat'` (its look kept, the
  boards gone).
- One demo deck: a road or space deck with `slides: 'canvas'`, made from an existing deck.

### 14.10 Acceptance

`fly-through/*.test.ts` unless named:

- `a fly-through without slides draws exactly as before` (`slides.test.ts`)
- `slidesOf reads the canvas kind's canvas as the scene and keeps an unknown name as the scene` (`slides.test.ts`)
- `canvasOf sees the fly-through as a transparent canvas sharing its stops` (`slides.test.ts`)
- `sanitizeFlyThrough keeps slides and cleans the canvas fields on any kind` (`sanitize.test.ts`)
- `pruneFlyThrough drops stray boards on any kind` (`edit.test.ts`)
- `a scenery road draws no billboards, posts or faces` (`road/layer.test.ts`)
- `a scenery space draws no board cards` (`space/layer.test.ts`)
- `the stack draws the world and the canvas at one t, the canvas in front, and lays the slides out by the canvas's planes` (`stack.test.ts`)
- `the canvas's track times its moves as the world's` (`stack.test.ts`)
- `a stack's still is the world's still under the canvas's` (`still.test.ts`)
- `flat slides play their own transition while the world moves` (`components/show/FlyThroughShow.test.ts`)
- `a deck on a 2D canvas over a road exports video frames that show both moves` (`export/video/fly-through.test.ts`)
- `a flat deck exports its own transitions over the moving world` (`export/video/fly-through.test.ts`)
- `a video frame keeps the road sky under the foreground canvas still` (`space/backdrop-still.test.ts`)
- `a video on a 2D canvas exports frames with the world under the canvas and its scenes laid out by the canvas's planes` (`export/video/fly-through.test.ts`)
- `a flat video plays its scene's own transition while the world moves behind it over the transition's time` (`export/video/fly-through.test.ts`)
- `the preview draws a video on a 2D canvas as the export does, and a flat one with its scene transition` (`components/video/PreviewStage-fly-through.test.ts`)
- `the Scenes control is offered on a video` (`components/fly-through/fly-through-mode.test.ts`)
- `an exported deck on a 2D canvas writes the world's and the canvas's runtimes, the canvas over the world` (`site/export.test.ts`)
- `a flat website's road runtime lays out no slides and draws no boards` (`site/runtime.test.ts`)
- `a flat space website keeps its sections in flow` (`site/runtime.test.ts`)
- `a space website on a 2D canvas keeps its sections on the canvas's boards` (`site/runtime.test.ts`)
- `a website scrolls the world and foreground canvas together and places sections on the cards` (`site/runtime.test.ts`)
- `an exported flat deck retains its transitions and paints its fills under the live layer` (`site/export.test.ts`)
- `a deck on a 2D canvas exports the stack's still and the world's transition to PowerPoint` (`pptx.test.ts`)
- `a flat deck exports the world's still and keeps the slides' transitions in PowerPoint` (`pptx.test.ts`)
- `the Slides control sets slides in one undo step and offers no 2D canvas on a canvas kind` (`components/fly-through/fly-through-mode.test.ts`)
- `on a 2D canvas the canvas panel moves a board on the same fly-through` (`components/fly-through/canvas/Panel.test.ts`)
- `on a 2D canvas the canvas panel moves a board on a video's fly-through` (`components/fly-through/canvas/Panel.test.ts`)
- `setFlyThrough sets slides and canvas ops act on the foreground canvas` (`agent/fly-through-ops.test.ts`)
- `a template on a 2D canvas gets the canvas-foreground look` (`looks.test.ts`)
- `the fly-through runtimes stay within their budgets` (`tools/tests/check-web-build-lazy.test.mjs`)
- E2E (Chromium): `a road deck on a 2D canvas plays in Present: the board and the road move together` (`e2e/web/slides-fly-through.spec.ts`), `a flat website road follows the scroll with no boards` (`e2e/web/site-fly-through.spec.ts`)
