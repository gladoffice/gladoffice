<!-- SPDX-License-Identifier: Apache-2.0 -->

# Living Photo

A still photo that moves in a seamless loop: water waves, clouds drift, the sun glows,
sparkles ride the water, while the subject stays still. User-facing name: **Living Photo**
(its Chinese name is set in the dictionaries); "cinemagraph" is only a search alias. Code says `living`. Never "Live
Photo" (Apple's name).

Owner decisions, 2026-11-18, and 2026-11-19: built on the branch `beta/living-photo`
behind the feature switch `FEATURE_LIVING`; it goes into **Alpha** (2026-11-19), and the
switch is on by default since 2026-12-31. Phase 1 uses no AI model beyond the one already shipped (U²-Net,
`packages/cutout`). SegFormer and every ADE20K-trained weight are not usable (non-commercial
licences); COCO-Stuff-trained and SA-1B-trained weights wait for the owner and are not used.
Depth uses no model (decision 2026-12-31): no depth model passes the rule that a model may not be
trained on data for non-commercial or research use only. That includes Depth Anything V2 Small,
whose weights are Apache-2.0: its teacher was trained on Virtual KITTI 2, its student on
ImageNet-21K, Places365, Objects365 and SA-1B. Depth is made from layers (3.3): a near/far
brush, the horizon, the frozen subject and the sky Detect already finds. Every model or data
licence is checked before use and recorded (ASSET-MODIFICATIONS.md, NOTICE.md, `/licenses`).
There is no "code layer" element. Clouds: 15 s period by default, wobble amplitude 0.6,
drift optional. Water detection is unreliable: water comes from the brush ("click to fill"),
and automatic water is offered only when the detector is confident.

Background (not normative): the plan `../tmp/living-photo/PLAN-zh.md` and the proofs of
concept `poc-effects/` (WebGL1 port of the owner's prototype: 160 fps at 1080p, MP4 fine)
and `poc-detect/` (horizon, sun and sky heuristics; U²-Net freeze).

## 1. Where it lives

- **Engine package** `packages/living-photo` (Apache-2.0, no npm dependencies): the data model, its
  cleaning, the plan, the WebGL1 runtime, the CPU reference, the analysis and the mask brush.
  Exports `.` (types, defaults, presets, `cleanLiving`, `livingPlan`), `./runtime`
  (`livingRuntime`, `LIVING_SOURCE`), `./analyse` (pure TypeScript, no DOM: runs in a worker
  and in the CLI), `./brush` (masks: pack, unpack, paint, fill). Dependency direction:
  `artboard → living-photo`, never back (`bun run check:cycles`). The picture editor's Smooth Skin
  and Replace Sky use `./analyse` alone (Detect's sky, the guided filter; image-editor.md).
- **Hosts:** the artboard editor, so Slides, Design, Website & App and Video all get it. No
  new editor kind. Docs, Sheets, PDF and the image editor are phase 2.
- **Feature switch `FEATURE_LIVING`** (`GLADOFFICE_FEATURE_LIVING`, on unless `off`;
  architecture.md, Feature switches). Off: no entry point shows, the runtime, panel and
  analysis are not in any bundle (`tools/check-web-build.mjs` proves it), and a document
  that has `living` data still opens: the picture shows as a plain picture and the data is
  kept on save. On (the default): everything below.

## 2. The data model

```ts
// packages/living-photo/src/types.ts; artboard re-exports it
interface ImageElement {
  /* … */ living?: LivingPhoto
}

interface LivingPhoto {
  v: 1
  seed: number // sparkles, grain; integer ≥ 0
  layers: LivingLayer[] // composited in the fixed order of LAYER_ORDER; one per kind
  masks?: string // data:image/png, RGBA: R water, G sky, B freeze, A near/far hints
  horizon?: number // 0–1 of the photo's height (uncropped photo coordinates)
  sun?: [number, number] | null // 0–1; null: the user confirmed there is no sun
}
type LivingLayer =
  | {
      kind: 'water'
      mode: 'waves' | 'ripples' | 'flow'
      amount: number
      speed: number
      scale: number
      angle?: number
    }
  | { kind: 'clouds'; amount: number; speed: number; drift: number }
  | { kind: 'glow'; amount: number }
  | { kind: 'rays'; amount: number }
  | { kind: 'sparkle'; amount: number; count: number }
  | { kind: 'fog'; amount: number }
  | { kind: 'depth'; amount: number }
  | { kind: 'push'; amount: number }
  | { kind: 'grade'; vignette: number; grain: number }
```

- Ranges and defaults (`DEFAULT_LAYERS`): water waves amount 0.6, speed 1, scale 1, angle 0
  (degrees, flow mode only: the direction the water runs, 0 = to the right); clouds amount
  **0.6** (the wobble amplitude), speed 1, drift **0** (0–1, the flow-map drift; it softens
  the clouds twice a period, so it is optional); glow 0.5; rays 0.4; sparkle amount 0.5,
  count 1200 (≤ 3000); fog 0.3; depth 0.4; push 0.4; grade vignette 0.3, grain 0.15. Every amount
  0–1, speed 0.25–4, scale 0.5–2.
- **The clock** is an ordinary loop step: `{ effect: 'living-photo', trigger: 'loop',
duration: 15000, params: { still: 0 } }` on the same image. Its duration is the period
  (default **15 000 ms**, 4 000–60 000). So pause, seek, cancel, reduced motion, the
  website's pause control, Video element `time` windows and the timeline row work as for
  `shader-bg`. An image with `living` but no `living-photo` step shows its still; a
  `living-photo` step on an image without `living` plays the default preset (`sea`).
- **The photo is never changed.** `src` stays the original, so Replace, crop, filters,
  mask and radius keep working; the live canvas sits inside the picture's crop box and takes
  the picture's CSS filters, so live and still frames match.
- **Masks:** one RGBA PNG, long side ≤ 1024, in uncropped photo coordinates. Without masks
  (or where a channel is empty everywhere) the defaults are: water below the horizon, sky
  above it, nothing frozen. The freeze channel wins over the others (no displacement, no
  sparkle, no fog). A missing horizon defaults to 0.5.
  Alpha holds the near/far brush as three exact values: 255 nothing painted (every file before
  depth), 254 near, 253 far. So close to opaque they cost the other channels nothing where a
  canvas premultiplies, and a reader without depth draws the same masks. They are never
  interpolated.
- **Cleaning** (`cleanLiving`, shared by `.glad` reading, templates and AI ops): `v` must be
  1; unknown layer kinds and duplicates are dropped; numbers are clamped to their ranges;
  `masks` must be a `data:image/png;base64,` URL of at most 2 MB (else dropped); `horizon`
  and `sun` clamped to 0–1; a result with no layers is dropped as a whole.
- **Presets** (`PRESETS`): `sea` (water waves, clouds, glow, rays, sparkle, push, grade),
  `lake` (water ripples, clouds, glow, push), `river` (water flow, clouds, push), `sky`
  (clouds, glow, rays, push), `night` (sparkle as stars in the sky mask, push, grade),
  `custom` (whatever the user set). A preset fills `layers`; it is not stored. No preset has
  `depth`: a Living Photo moves in depth only where someone switched it on. A reader without the
  layer drops it, as any unknown kind, and plays the rest.
- Undo: a slider drag is one step (as the filter sliders); one
  brush stroke, one fill click, Detect, a preset, Remove Living Photo are one step each.

Acceptance (`packages/living-photo/tests/clean.test.ts`,
`packages/artboard/src/export/gladoffice-file.test.ts`): `cleanLiving keeps a valid photo`,
`unknown layer kinds and duplicates are dropped`, `numbers are clamped to their ranges`, `a
mask that is not a PNG data URL or too large is dropped`, `living survives save and reopen`,
`a document with living opens and saves unchanged`, `the validator
accepts living-photo on images only` (the `.glad` reader and the validator share the
effect list `packages/artboard/src/template-rules/animation-effects.mjs`; the validator
takes `living-photo` as a loop on an image only).

## 3. Rendering

### 3.1 One runtime

`livingRuntime()` (`packages/living-photo/src/runtime.ts`) is self-contained like
`artboardShader()` (serialized with `toString()` into exported HTML): it
references nothing outside its own body. WebGL1 only, no float textures, no extensions
required.

```ts
interface LivingRuntime {
  /** load the photo and masks once per plan source; resolves false without WebGL */
  prepare(plan: LivingPlan): Promise<boolean>
  /** a canvas over `box` drawing the loop for the step's clock (a Web Animation the player
   *  pauses, seeks and cancels), `local` ms in; `u` removes it */
  mount(
    box: HTMLElement,
    plan: LivingPlan,
    local: number,
    paused: boolean,
  ): { a: Animation[]; u: () => void }
  /** the frame `t` ms into the loop at w × h output px; null without WebGL */
  frame(plan: LivingPlan, w: number, h: number, t: number): Promise<ImageBitmap | null>
  /** the still (`plan.st` ms) as a data URL (JPEG; WebP or PNG for a see-through photo), cached by plan and size; null without WebGL */
  still(plan: LivingPlan, w: number, h: number): Promise<string | null>
  /** drop every texture and the shared context */
  dispose(): void
}
```

`livingPlan(living, { src, crop, period, still, seed, repeat })` builds the compact
`LivingPlan` (the cleaned layers, the photo and mask sources, the crop rectangle in photo
coordinates, the period, the still offset, the seed: `living.seed`, else the one passed in,
which the artboard takes from `fnv1a` of the element's id). The types are in
`packages/living-photo/src/types.ts`.

- **A see-through photo** keeps its outline: every frame and the still have the photo's alpha
  where the photo lies, whatever moves inside it, since the photo shows under the canvas.
- **Passes per frame** (as the POC): a bright pass and god rays at ¼ resolution (24 radial
  samples about the sun), sparkles as `GL_POINTS` (point size capped by
  `ALIASED_POINT_SIZE_RANGE`) riding the water displacement, and a final composite: base
  colour (water displacement, clouds, crests, glow and its horizontal flare, fog), plus rays
  and sparkles, then the grade (highlight soft-clip, vignette, grain from a 12-frame bank).
  The photo is uploaded once at long side ≤ 2048, upsampled ×2 Catmull-Rom with an unsharp
  mask (0.35) when the output is larger than the photo.
- **Water modes.** `waves`: the prototype's perspective waves below the horizon (Z =
  1/(d + 0.035), four sines, amplitude × d). `ripples`: small isotropic sines, weaker with
  distance, for lakes. `flow`: displacement along `angle` with a two-copy flow map
  (cross-faded half a period apart) plus ripples at 35 %; the y component is scaled by the
  photo's aspect so the angle is true on screen. Crests (a 10 % warm highlight on wave
  tops) are part of `waves`. `scale` divides the spatial frequency and multiplies the
  amplitude by √scale; `amount` 0.6 draws the prototype's waves.
- **Clouds:** low-frequency wobble with amplitude `amount` (0.6 by default) where the sky
  mask is; with `drift` > 0, the flow map drifts them sideways (cross-fade, so they soften
  twice a period). Water `flow` and cloud drift share one flow phase (the water's) when
  both are on.
- **Seamless loop:** time enters only as the phase φ = ((still + t) / period) mod 1; every
  angular frequency is 2πk/period for a whole k (`speed` picks k, never fractional), push is
  "in and back" (e = ½ − ½ cos 2πφ), sparkle twinkle k = round(ω·period/2π) for ω 3.3–8.8
  rad/s (k 5…14 at 10 s, as the prototype), glow pulse k = 1 and 2, grain a 12-frame bank
  whose index is ⌊φ·30·period_s⌋ mod 12. `frame(t) = frame(t + period)` exactly.
- **Masks in the shader:** displacement and sparkles are multiplied by a smoothstep of the
  mask, and frozen pixels (B) sample the photo undisplaced; displaced lookups never pull
  from frozen pixels by more than the feathered edge (the mask is guided-feathered on
  creation, 4.2).
- **Deterministic:** sparkle positions from mulberry32(seed), weighted by brightness ×
  warmth in the water mask (squared; a picture with no warm water: brightness⁴), never in
  the freeze mask; without a water layer (`night`) by brightness in the sky (stars, not
  riding); no `Math.random`. Push zooms by 0.15 × amount at its peak toward a quarter of
  the way to the sun (staying inside the crop).
- **CPU reference** (`reference.ts`): the displacement field of water and clouds and the
  phase function in plain TypeScript, the same formulas as the GLSL, for unit tests. The
  constants live in `LIVING_K` there and in `K` inside the runtime's body; a test parses `K`
  out of `LIVING_SOURCE` and compares.
- `livingPlan(undefined, …)` (a `living-photo` step on an image without `living`) plans the
  `sea` preset; the seed is `living.seed` when it is a number, else the one passed in.

### 3.2 Where it plays

| Where                                                                  | What shows                                                                                                                       |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Editor canvas, panel closed                                            | the still (an `<img>` over the photo in the crop box; until the still is ready, the photo)                                       |
| Living Photo panel open and Preview on, or the Animate panel's preview | that one picture live                                                                                                            |
| Present, the Video stage, the presenter view                           | live, for as long as its page shows: not bounded to 5 s like other loops (owner decision, 2026-11-19; motion/principles.md, 1.5) |
| Exported website                                                       | live for as long as the page shows (it has the page's pause control); under reduced motion the photo                             |
| Thumbnails, page strip, slide sorter, PNG, JPEG, PDF, print            | the still                                                                                                                        |
| Reduced motion (`reduce.ts`) or `doc.motion.policy`                    | the still                                                                                                                        |
| No WebGL, a shader that does not compile, a lost context               | the photo                                                                                                                        |

- One WebGL context per runtime, shared by every living picture of the frame (drawn on an
  OffscreenCanvas or a hidden canvas, handed to each picture's own `bitmaprenderer` canvas).
  At most **6** play live at once; the rest show their still. Off-screen
  (IntersectionObserver) and `document.hidden` pictures do not draw. At most 30 fps; backing
  store by DPR (≤ 2), long side ≤ 2048.
- The canvas is `aria-hidden`; the picture keeps its own alt text.
- WCAG 2.3.1: no layer flashes more than 3 times a second over a large area (sparkles are
  small points; glow pulses at k ≤ 2 per period).

**In the artboard** (`packages/artboard/src/animation/`):

- `living.ts`, light and always bundled: `isLiving(el)` (the switch on, a photo, and
  `living` or a `living-photo` step), `livingCrop(el)` (the part of the photo the box
  shows, uncropped photo coordinates, the same whatever the flips), `livingStep(el)`,
  `elementLivingPlan(el, repeat?)` (the plan from the element and its step: what the still,
  the video export and the panel's preview hand the runtime) and `sanitizeLiving` (the
  `.glad` reader's call of `cleanLiving`). The effect context of a `living-photo` step on an
  image carries `image: { src, crop, living? }` (`EffectContext.image`, filled in
  `timeline-compile.ts`); the effect's `runtime` turns it into the step's `lp` plan, and
  only with the switch on.
- `living-runtime.ts`: the runtime **loads on use**. `loadLivingRuntime()` is the one
  `import('@gladoffice/living-photo/runtime')`, behind `if (FEATURE_LIVING)`, memoised
  (one runtime, one WebGL context, for the app); a failed load is retried on the next use.
  Nothing imports the runtime statically, so a page without a living picture never fetches
  it and an off build does not hold it. The players' pieces (`livePieces` in `pieces.ts`)
  get `liveLivingRuntime()`: the runtime itself once loaded; before that a stand-in whose
  `mount` starts the load and returns a stand-in clock (an animation that changes nothing,
  timed as the step: the player pauses, seeks and cancels it as any other); when the
  runtime arrives it mounts over the box at the stand-in's time and its own clock follows
  the stand-in's every frame. So the player never waits, and the first living picture plays
  live as soon as the chunk is there (until then its still shows). `artboardPieces` takes
  the runtime as its sixth argument (in exported HTML only on a page with a living picture) and mounts it in the
  picture's `[data-living]` box; the player mounts the pieces for a step with `lp`.
- `living-still.ts`: `livingStill(el)` (a promise of its data URL, null without WebGL
  or when the picture is not living) and `livingStillNow(el)` (the cached one, undefined
  while it is drawn), cached by photo, Living Photo, period, still and size; the size is the
  box at 2×, long side ≤ 2048. `livingStills(page)` draws every still of a page (groups
  included).
- `ImageBody.svelte`: a living picture has a `[data-living]` box inside its picture part
  (so pans and zooms move it), the size of the frame, with the photo's filters and flips;
  the still is an `<img>` in it once drawn, and the live canvas mounts there.
- **Captures:** `mountRenderedPage` (`export/rasterize.ts`, used by PNG, JPEG, PDF, print,
  thumbnails and the AI's render) awaits `livingStills(page)` before it mounts the page, so
  the page shows the stills at once and the capture waits for them as for any picture.
- Reduced motion, `doc.motion.policy` and the still policies drop `lp` (`reduce.ts`), so
  the picture shows its still; `boundLoops` leaves a living photo's loop alone (`bounded.ts`).

Acceptance (`packages/artboard/src/animation/living.test.ts`, switch off;
`living-on.test.ts`, switch on): `the living-photo effect is a 15 s loop that carries its
phase, still under reduced motion`, `the catalogue has a row for images only, listed nowhere
with the switch off`, `off, a living picture is a plain picture: no plan, no still, no
runtime`, `the crop is the part of the photo the box shows, whatever the flips`, `the
Animate panel lists Living Photo for pictures only`, `the clock step carries the picture's
plan: period, still, crop and seed`, `reduced motion and a still policy drop the live
picture; bounded loops leave it`, `the pieces mount the runtime in the picture's crop box`,
`before the runtime loads, a stand-in clock plays and the runtime mounts when it arrives`,
`a still is drawn once per photo, Living Photo and size, at twice the box`, `the canvas
shows the still over the photo in the crop box once it is drawn`, `a DOM capture (PNG, PDF,
thumbnails) waits for the still and shows it`; `tools/tests/check-web-build-lazy.test.mjs`:
`a build with Living Photo off holds no living runtime, analysis, brush or panel but keeps
its model`.

Acceptance (`packages/living-photo/tests/*.test.ts`): `the phase wraps at the period`,
`frequencies are whole harmonics of the period`, `the displacement is zero in the freeze
mask`, `the displacement is zero above the horizon without masks`, `sparkle positions
depend only on the seed`, `livingPlan resolves a preset`, `the runtime source references
nothing outside its body`. E2E (`e2e/web/living-photo.spec.ts`, switch on, Chromium):
`a living photo plays in present mode and frame at 0 equals frame at the period`: the test holds
the live clock at 0, at half a period and at the period, and compares 64 × 36 cell averages; `a see-through photo stays see-through, live and still`.

### 3.3 Depth from layers

The `depth` layer moves near things a little more than far ones, as if the camera swayed sideways
once a period: each point of the photo shifts by `amount` × 3 % of the shown width × its
nearness × sin 2πφ. At φ = 0 nothing is moved, so the usual still is the photo.

**The nearness field** (0–1, `near-field.ts`, handed to the runtime and part of `LIVING_SOURCE`;
on the weights' grid, made once per photo, masks and horizon, and only for a plan with depth) comes
from the hints there are, later ones over earlier ones:

1. Ground: 0.15 at the horizon and above it, rising evenly to 1 at the bottom edge (what a flat
   ground does under a sideways camera, so it shears and never tears).
2. Sky (the sky mask): 0.
3. Painted far: 0.
4. The subject (freeze, unless painted far) and what is painted near: each connected part has one
   value, 1 when any of it is painted near, else the nearness of the ground at its lowest point,
   where it stands, so its feet do not slide.

What 3 and 4 name is **fixed**: one value all through, up to its edge, however narrow or close to
another. Only the rest is smoothed, over about 6 % of the long side, finer and finer with the
fixed values put back each time: a subject is never bent, the background beside it stretches
instead. Nothing is invented behind a subject, nor beyond the photo: towards its left and right
edge, and a see-through photo's outline, all nearness fades to 0 over 4 % of the long side, so they
stand still and no place shows twice. A crop inside the photo moves up to its own edge. Water,
clouds, fog and sparkles move with their place. It is not a depth map: a wall or a house the hints
do not name moves with the ground it stands before, and the near/far brush is the remedy.

Acceptance (`packages/living-photo/tests/depth.test.ts`): `the ground rises in nearness from the
horizon to the bottom edge`, `the sky is farthest`, `a subject is as near as the ground it stands
on, in one piece`, `painted near in one place, a whole U-shaped railing is near`, `two subjects side
by side do not bend each other`, `a stroke of Far is far all through, however narrow`, `nearness
falls off outside a subject, smoothly`, `at the left and right edge nothing moves, so nothing is
missing there`, `at the outline of a see-through photo nothing moves, and no
place shows twice`, `without hints only the ground counts`; (`brush.test.ts`) `near and far are
hints of their own: they leave the masks, replace each other, and erase clears them`; (`clean.test.ts`) `depth is
kept and clamped; no preset has it`;
(`LivingPanel.test.ts`) `Depth has its strength and the near/far brush; a stroke is one undo step`,
`the near/far brush goes down when Depth is switched off, its row shut or the panel closed`.

## 4. The editor

### 4.1 Entry points (behind `FEATURE_LIVING`; no others)

1. The image context toolbar (`ImageControls.svelte`): **Living Photo** beside Remove
   Background (`data-command="image.living"`).
2. The Animate panel: with an image selected, the loop group lists **Living Photo** (the
   `living-photo` row, `only: ['image']`); choosing it adds the clock step and opens the
   Living Photo panel.

3. The picture's context menu (`components/canvas/contextMenu.ts`): **Living Photo…** below
   Edit image; it opens the Living Photo panel on that picture (owner decision, 2026-11-18).

**No Home card**, now or later (owner decision, 2026-11-18): Living Photo is an effect on a
picture in a document, not a document of its own.

### 4.2 The Living Photo panel

A side panel in the Animate panel's place (`PanelSheet` at phone width), loaded on first
use (`LazyPart`). Opening it on a picture without `living` applies the `sea` preset after
Detect (one undo step; the clock step is added in the same step when the picture has none,
so the picture plays). That happens once per picture the panel opens on: a picture that loses
its Living Photo while the panel is open (Remove, an undo) gets no new Detect. Any edit in the panel adds the clock step the same way. The panel
edits `ui.living` (the picture it was opened on; a single picture selected while it is open
becomes its picture) and closes when that picture leaves the page or after Remove Living
Photo. Rows, top to bottom:

- **Preview** (toggle, plays the picture live), **Show masks** (toggle), **Detect** (runs
  the analysis; busy state shown at once).
- **Preset** (select: Sea, Lake, River, Sky only, Night sky, Custom). Changing a layer makes
  it Custom.
- **Effects:** one row per layer kind with an on/off checkbox and a disclosure for its
  sliders (`SliderRow`): water (mode segmented Waves | Ripples | Flow, strength, speed,
  scale, and in Flow an angle), clouds (strength, speed, drift), glow, rays, sparkle
  (strength, count), fog, depth (strength, and the brush **Near | Far**, which paints with the
  size of the Masks rows; Fill, Select in the image editor… and Erase work on it too), push,
  grade (vignette, grain). A layer that needs the sun is
  disabled with "No sun found" and a **Place sun** button when `sun` is null or missing.
- **Masks:** segmented **Water | Sky | Freeze | Erase**, brush size (8–256 px of the
  photo's long side at 1024), softness, the **Fill** tool ("click to fill": a click grows a
  region of similar colour from the clicked point, guided-feathered; shift-click adds to the
  channel without clearing) and **Freeze subject** (U²-Net through `@gladoffice/cutout`,
  first use downloads it, its progress shown under the button as the cutout dialog shows
  it; the result is intersected with the neighbourhood of water ∪ sky, `analyse`
  `freezeNear`, and added to the freeze channel; no subject near water or sky says "No
  subject was found next to the water or the sky." and changes nothing; a failure says
  "Freeze subject could not run."), and **Select in the image editor…** (decision 2026-12-31,
  budget 60 lines): Edit image opens on the photo, and on Apply its selection, scaled to the
  masks' size, replaces the chosen channel; a photo changed there is applied first, as Edit
  image does, and Cancel or no selection leaves the masks. Closing the panel stops Detect and Freeze subject: they
  write nothing any more. Fill, Detect and Freeze subject
  write into the picture they began on, and write nothing where an undo or a redo changed its
  masks or took away its Living Photo meanwhile. A mask segment shows pressed while the
  brush or Fill is armed; pressing it again, or Esc, puts the tool down so clicks select
  and move again.
- **Horizon** (dragged on the canvas) and **Sun** (click to place, drag to move). Both are Tab
  stops that the arrow keys move by 1 % of the frame, 10 % with Shift; Enter on Place sun puts
  the sun in the middle and the focus on it (`the keyboard places the sun, and the arrows move
it and the horizon`).
- **Loop:** length (select 8, 10, 15, 20, 30 s; default 15), seed (number and **Shuffle**).
- **Export as video or animation…** and **Remove Living Photo** (removes `living` and the
  step in one undo step).

On the canvas, only while the panel is open (the picture's selection handles hide, as
during Crop): masks tinted (water, sky, freeze hatching, near and far) in
chrome tokens, never in the document; the horizon line and the sun handle. At phone width
the picture moves, smaller if need be, above the panel's sheet, also when the sheet grows (`on a phone the
picture stays above the sheet when the panel's rows make it taller`). Every button and
select shows `cursor: pointer`. Strings are natural English keys in
`packages/artboard/src/i18n/en.ts` (the artboard's dictionary has no `living_*` style keys;
ambiguous words carry a `|Living Photo` context); other languages are delegated.

Files (`packages/artboard/src/components/panels/living/`, all loaded on use): `LivingPanel`
and `LivingLayers` (the rows), `LivingOverlay` (the canvas marks, mounted by
`CanvasViewport` while the panel is open), `edit.ts` (each edit one `updateElements`),
`session.svelte.ts` (the masks in memory, the tools, Detect, Fill, Freeze subject),
`pixels.ts` and `detect.worker.ts` (the photo at the masks' size; Detect in a module
worker), `coords.ts` (a pointer through rotation, zoom, crop and flips to photo
coordinates), `export-picture.ts` (`exportLivingPicture(id)`: the Export button's action, the
one-picture export of section 5). Always bundled and light: `panels/living-open.ts`
(`openLivingPanel(id)`, the entry points' call).

Acceptance (`packages/artboard/src/components/panels/living/LivingPanel.test.ts`, switch on;
`LivingPanel-off.test.ts`, switch off; `coords.test.ts`): `the panel shows the spec's rows
for the picture`, `a slider drag is one undo step`, `a preset sets the layers and changing
a layer makes it Custom`, `Remove Living Photo removes living and the step in one undo
step`, `opening on a picture without living runs Detect and applies Sea in one undo step`,
`a brush stroke and a fill click are one undo step each`, `Freeze subject freezes the
subject next to water or sky, and says when it finds none or fails`, `Freeze subject writes
nothing when an undo changed the masks during the download`, `Freeze subject writes nothing when an undo took the
Living Photo away meanwhile`, `closing the panel stops Freeze
subject without a message`, `closing the panel during Detect writes nothing`, `a picture that
loses its Living Photo while the panel is open gets no new Detect`, `a second fresh picture selected during Detect gets its own Detect`,
`the image editor's selection becomes the chosen mask, one undo step`, `a picture changed in the image editor is applied too, and Cancel changes nothing`, `the loop length and the seed are
the step and the seed`, `the three entry points open the panel on the picture`, `with the
switch off no entry point shows`, `a pointer maps to photo coordinates through rotation,
crop and flips`, `photo coordinates map back to the box`; `packages/image-editor/tests/modal.test.ts`:
`a host that asks for it gets the selection, and whether the picture changed`.

### 4.3 Detect (`analyse`, pure TypeScript on RGBA)

`detect(rgba, w, h)` takes the photo at the masks' size (long side ≤ 1024), analyses it on a
grid of 320 px (`WORK_SIDE`) and returns

```ts
interface Detection {
  horizon: number | null // 0–1 of the height at the middle column; null below 0.35
  sun: [number, number] | null // 0–1; null below 0.5
  masks: { water: Uint8ClampedArray; sky: Uint8ClampedArray } // 0–255 at w × h, feathered
  confidence: { horizon: number; sun: number; sky: number; water: number } // 0–1
  notes: string[] // what was measured, for tuning
}
```

The thresholds are `DETECT_MIN` (horizon 0.35, sun 0.5, sky 0.2) and `WATER_MIN`; a mask
below its threshold comes back empty, so the defaults of section 2 apply.

- **Horizon:** Hough vote of horizontal edges within ±3°, scored by columns covered times
  the colour difference of the bands above and below (the largest difference wins a tie,
  so ripples under the line do not pull it down), refined at full size.
- **Sun:** brightness maxima checked for compactness, ring contrast, sky share in the ring
  (the sky mask, or above a confident horizon), a halo that fades outwards in most
  directions and is warm (red over blue), size, and a lit sky (a dark sky, as at night,
  has no sun: lamps are not suns); its brightness is the largest channel, since a sunset
  sun is orange; below the horizon × 0.3. Below 0.5 confidence: `sun` stays unset. A
  white midday sun in a blue sky is not found (the user places it).
- **Sky:** region growing from the top edge's smooth pixels, not crossing a confident
  horizon (≥ 0.35), small holes filled; the confidence rewards a crisp boundary, a smooth
  inside, a plausible area and no leak to the bottom edge.
- **Water:** only when the horizon confidence ≥ 0.6, a "no water" check passes (the band
  from 5 grid px under the horizon shows horizontal ripples or a mirror image of the sky,
  ≥ 0.7, and is not land) and the water score is high (confidence ≥ 0.5); otherwise the
  water channel stays empty and the panel says "Paint or fill the water" (owner decision).
  The water layer is off until the water channel has pixels or the horizon is confident.
- **Guided feather:** `guidedFeather(guide, mask, w, h, radius?, eps?)`, a guided filter
  (radius long side / 96, eps 2e-3) with the photo's luma (`luminance`) as guide, used for
  every mask the analysis or the fill produces.
- **Fill:** `fillRegion(rgba, w, h, x, y, tolerance = 12)`: 4-connected growth on the
  CIE L\*a\*b\* distance (ΔE76, on the photo blurred by long side / 256) to the running mean
  of the pixels taken, then guided feather; 0–255 at w × h. The panel puts it into the
  chosen channel with the brush's `fill` (replace, or add with shift).
- **Freeze near:** `freezeNear(freeze, water, sky, w, h, radius = long side / 32)`: the
  connected parts of the subject mask (`@gladoffice/cutout`'s `findSubject`, 0–255) that
  come within `radius` of water or sky (≥ 128), at their own values; the rest is dropped.
- **Speed:** detect is a few hundred ms in Node at 512–1024 px; the artboard runs it in a
  worker. The resampling is `@gladoffice/cutout/mask`'s `resample` (no model in that
  import).

Acceptance (`packages/living-photo/tests/analyse.test.ts`, synthetic images built in the
test): `the horizon of a two-band image is found within 1 % of the height`, `a bright disc
in the sky is the sun`, `a photo without a bright disc has no sun`, `sky grows from the top
and stops at the horizon`, `water stays empty when the horizon is not confident`, `fill
grows a uniform region and stops at an edge`, `the guided feather keeps an edge sharp`,
`freezeNear keeps only the subject next to water or sky`, `the sea under a confident horizon
is water`. Calibration set (not in git):
the 12 photos of `../tmp/living-photo/poc-detect/` with the POC's verdicts, re-scored in
`../tmp/living-photo/` by the lead.

### 4.4 The brush (`brush`)

The masks image in memory is `{ w, h, data }` (RGBA bytes, A always 255, so a canvas
round-trip loses nothing to premultiplying), `maskSize`/`emptyMasks` give its size for a
photo (its aspect, long side ≤ `MASK_SIDE`). `paint(masks, channel | 'erase', x, y,
radius, softness, from?)` paints one segment from the previous pointer position to (x, y)
in mask px: full strength inside radius × (1 − softness), a smooth fade to the radius; a
channel takes the larger of its value and the brush, `near` and `far` set the hint where the brush
is at least half strong, `erase` lowers all three and clears the hint; it returns
the changed box. The channels are stored independently; where freeze is set it wins when
drawn. `fill(masks, channel, region, add)` puts a `fillRegion` result into a channel.
`packMasks` and `unpackMasks` (browser only) turn it into the PNG data URL and back.

Acceptance (`packages/living-photo/tests/brush.test.ts`): `the masks keep the photo aspect
with the long side at most MASK_SIDE`, `a stroke paints the chosen channel`, `erase clears
every channel`, `a fill replaces the channel, or adds to it with shift`; pack and unpack in
the browser (E2E).

### 4.5 The sound

A page with a living picture can have one sound that goes on and on: rain, waves, a stream, a fire,
birds. It is off by default. The panel's last row is the Sound row of the Animate panel
(`SoundPicker`, with `only`): None and twelve loops of the built-in library (`AMBIENCE`,
`components/panels/living/ambience.ts`), with ▶. A video document has no such row: its sounds are on
its lanes.

**The model has nothing new.** The sound is an ordinary audio clip with `loop` and a Play effect
that starts it with the page, as background music is, placed under the music's icon when there is
one; the media toolbar sets its volume. Which sound it is, its own WAV says (`sfxWav`'s mark; `loopSoundOf`
in `sound/loop-sound.ts` reads it), so `.glad` needs no field and a `.pptx` opened again still has it.
A built-in loop put on the page another way is the page's sound too; one in a group is the user's
own, as with background music. A choice replaces the one before and keeps its place and volume; each
is one undo step. It starts before the page's own effects, so it waits for none. Remove Living Photo
takes the sound along when no other picture of the page lives. In every other way it is an ordinary
looping sound: it stands still at a pause point, in Present and in a video.

**No seam.** The library's loops join at a step no larger than their usual one (`loopSeam`). What
plays them must not spoil that:

- _Present and the website:_ Chromium's `<audio loop>` is silent for 3 to 8 ms at each join
  (measured 2026-12-31 in Chromium 151; Firefox 153 has no gap), a tick in steady rain. So
  `media/seamless.ts` lets Web Audio repeat the WAV's samples while the element stays the player.
  This is for plain playback only: moved, at another speed, or where Web Audio cannot start (no click
  yet, a folder opened from the disk) the element is heard as it is, with the browser's join. A pause,
  as when the slide is left, stops the samples and the audio context. An exported page carries this
  script only when it has such a sound.
- _Video:_ the export renders the loop at the mix's 48 kHz (`planAudio` gives the sound's id, not its
  file), so nothing is resampled across the join. "Export as video or animation…" takes the page's sound along; when that file itself is
  repeated by a player, the sound starts over with it, since the picture's period and the loop's
  length differ.
- _PowerPoint_ gets the WAV as a looping clip that starts with its slide; how PowerPoint joins it is
  PowerPoint's.

Agents: not in the ops (`headless-parity.json`, `artboard:living.*`).

Acceptance (`components/panels/living/ambience.test.ts`): `the Sound row is None at first, lists
loops only, and a choice is one undo step`, `a second choice takes the first one's place and keeps its
volume; None removes it`, `it starts with the page, before an entrance that waits`, `a choice that comes late is dropped: a newer one, or no living picture any
more`, `Remove Living Photo takes the sound with the page's last living picture, in one step`, `a video
document has no Sound row`, `a video export repeats the loop's own samples: no join is louder than
the sound itself`, `an exported page repeats it without the browser's gap; one without it carries no
script`; (`media/seamless.test.ts`): `the samples themselves repeat while the player plays, at its
volume and mute`, `a pause, as when its slide is left, stops all it started; the next start goes on`,
`moved or at another speed, the player itself is heard`, `the player is heard as it is where Web Audio cannot start or the file cannot be
read`; (`packages/pptx-artboard/tests/living.test.ts`): `a sound goes over and over from the start of its
slide, and is the same sound when opened`.

## 5. Export

| Target                                                             | Phase 1                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MP4, WebM, GIF, APNG, animated WebP (a page or the whole document) | the picture is a layer that draws its own frames, like a 3D clip (video.md, 12): `export/video/split.ts` marks it, `run.ts` opens a reader on `livingRuntime().frame` at the output size for each frame time (in the worker's OffscreenCanvas when WebGL works there, else on the page); `draw.ts` places it with the picture's transform, crop, radius, mask and filters. Never the per-frame screenshot path. Without WebGL the still is drawn and the export notice says so. |
| One picture, from the panel's **Export as video or animation…**    | a temporary one-page document the size of the picture's frame, as long as the chosen number of periods (default 1: one period loops seamlessly in any looping player, and keeps GIF and WebP files half the size; lead decision 2026-11-19), handed to the existing `ExportDialog` (as Save as picture does) with MP4 chosen; GIF is offered smaller (≤ 640 px, 15 fps).                                                                                                        |
| PNG, JPEG, PDF, print, thumbnails                                  | the still, through the DOM capture                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| PowerPoint                                                         | a looping MP4 of one period that starts with its slide (below, PowerPoint)                                                                                                                                                                                                                                                                                                                                                                                                      |
| Word, SVG, HyperFrames, Remotion                                   | the original photo                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| HTML website                                                       | live over the original photo (below, The website)                                                                                                                                                                                                                                                                                                                                                                                                                               |

Encoding reuses WebCodecs + Mediabunny 1.66.8, MediaRecorder fallback, gifenc and our APNG
and WebP writers; nothing new. Progress shows at once and the export can be cancelled.

**The layer** (`packages/artboard/src/export/video/`):

- `split.ts`: a picture whose `living-photo` step carries a plan (`Step.lp`, so the switch is
  on and motion is not reduced) is a clip of its own (`LayerMeta.media`, `living: true`),
  its clock starting when its step starts on the page's clock (`clock`; before it, its still
  shows). The `living-photo` step is never a sampled step: with the switch off or under
  reduced motion the picture is a plain layer showing its still or its photo, never the
  per-frame screenshot path.
- `layers.ts`: the clip carries `living: LivingClip` (`livingClip(el, plan, scale)`): the
  step's plan, with the photo and masks handed over as blob URLs (a worker may fetch blob
  URLs where the content policy refuses data URLs; revoked when the page is let go), the
  frame's output size (the box × the page's scale, long side ≤ 2048 as the runtime caps it)
  and the box's look (corners or mask shape, border, filters, flips).
- `living.ts`: `livingReader(clip)` opens the runtime (`loadLivingRuntime`, so it loads only
  when a page has a living picture) and draws each frame with `frame(plan, w, h, t)`, where
  `t = livingClock(plan, seconds)`: ms into the loop, wrapping at the period (a bounded
  loop holds its end, its still, after `r` periods). The runtime's frame is the box's part
  of the photo (`livingCrop`); the reader draws it in the box as
  `ImageBody` shows it: clipped to the mask outline or the corners (circle: an ellipse), the
  border filled inside the box and the photo inside it, the picture's adjustments as a canvas
  filter (blur scaled to output px), mirrored about the centre with the flips. `draw.ts` places that
  frame in the element's box with the layer's moves, clips, filters and masks, as any clip.
- `run.ts`: the reader runs where the frame loop runs (the worker's OffscreenCanvas, or the
  page); when it cannot (no WebGL there), the page draws the frames (`PageSession.artwork`,
  the SVG editor pictures' path, its frames kept for reuse); when that fails too, the layer
  shows its captured still and the export notice says `living-still`: "Living photos are
  shown still: this browser cannot draw them (no WebGL)."
- Not drawn in a frame of the live layer (phase 1): the picture's shadow, its film grain, a
  recolour effect, and a pan or zoom inside its frame (a picture with picture parts stays a plain
  layer with its still).

**One picture** (`export/video/living-picture.ts`, `components/panels/living/export-picture.ts`):

```ts
/** opens the Export dialog on picture `id` alone (the panel's button) */
exportLivingPicture(id: string, periods = LIVING_EXPORT_PERIODS /* 1 */): void
/** the pure part: the temporary document */
livingPictureDocument(source: ArtboardDocument, el: ImageElement, periods?: number): ArtboardDocument
```

The document is a design `el.width` × `el.height` with one page (white background) holding
a copy of the picture at 0, 0, unturned, with its crop, flips, filters, corners, mask and
border; its shadow, `time`, link and every other effect are dropped; its `living-photo` step
is kept (delay 0), or the default 15 s one added; the page lasts `periods` × the period
(`advanceAfter`). It takes the source's name, theme, design, template and motion seed; the
open document is not changed. The Export dialog shows it while it is open
(`ui.exportDoc`, cleared when the dialog closes) and opens through `ui.exportPreset`: MP4,
1080p (short side), 30 fps; picking GIF offers 15 fps at 480p, or 360p when 480p would make
the long side more than 640 px.

**The website** (`export/html/living.ts`; phase 1b, budget 130 lines). A page carries
`LIVING_SOURCE` once, and only when one of its steps has an `lp` plan; the text loads for such
a document only (`loadLivingSource`). The photo and the masks are files: the timeline's plan
has neither, and the runtime takes them from the markup (the picture's `<img>`, and an
`<img>` with the masks in the `[data-living]` box that is never shown), so whatever moves the
page into a folder or puts its files inline moves them too. The export never holds the still:
until the runtime draws, under reduced motion and without WebGL the page shows the photo. A
page whose CSS fits the photo to another box (a website's narrower widths) has the part shown
worked out from that box, again on a resize. A folder opened from the disk (`file://`) shows the
photo, since a browser gives a canvas no file there; the single file plays.

**PowerPoint** (`export/living-pptx.ts`, `withLivingVideos`; phase 1b, budget 130 lines). In a
PowerPoint export and in a save onto an opened `.pptx`, a living picture becomes a video in
its place: one period at 1080p (short side; the long side at most 1920 px) and 30 fps, `loop`, the picture
at rest as its poster (drawn as the page shows it: flips, filters and border), with
the picture's name, alternative text, link and other effects; a Play effect starts it with
the slide. The clips of the last four are kept, so a second export encodes nothing. An
opened deck keeps this code for a save offline, not the video export: offline the photo stays. The photo
goes in its place when a clip cannot look like it (turned, rounded, masked, clipped, see-through
as an element or in its photo, in a group that is turned, faded, cut or blended,
blended, recoloured, with film grain, a shadow, a glow, a soft edge or a reflection) and when
this browser encodes no H.264 or draws no WebGL.

**A `.pptx` opened again** (`export/living-mark.ts`, `packages/pptx-artboard/src/living.ts`). A living
picture in a `.pptx`, as a clip or as its photo, carries a mark: our own extension
(`<p:ext uri="{5B0E5C0B-…}">`) in the shape's `p:nvPr`, made by `livingMark` from the whole
picture: the layers, horizon, sun and seed, the clock (length, delay, resting frame) and every other
setting but its place, name, link and other effects. A picture without the clock has none. The painted
masks, and for a clip the photo, are image parts the mark names. When the file is opened, a
marked shape is the living picture again. The mark also has a checksum of the clip, the photo and
the masks: where one is missing or another, as after Change Picture or a program that drops what
it does not know, the shape stays the clip or photo it is. The photo and masks make the file larger by
their size.

A save onto the opened file has one rule (`withLivingVideos` with the file's deck). A picture whose
mark is one of the file's (moved, grouped, renamed, resized in proportion, with another effect: all
the same) keeps that clip or photo, and nothing is encoded. Any other goes the way of an export, with
its new mark. Where no clip can be made of it, as offline or without H.264, the file keeps the clip it
has while the photo is the same, with the new mark: PowerPoint shows the motion as it was until a
save can make the clip, and GladOffice the new one.

**Agents** (`agent/living-fields.ts`; phase 1b, budget 90 lines). `updateElement {set: {living}}`
and `addElement` with `living`, on images: `{preset?, layers?, horizon?, sun?, seed?}` over what
the picture has, through `cleanLiving`; it adds the clock step when there is none, `null`
removes both. Painted masks stay and cannot be set. The read-out shows `living` with the
masks named only. The in-app assistant, the CLI and the MCP server share it; the field list
(`guide design`) explains it, so the MCP tool list does not grow.

Acceptance (`packages/artboard/src/export/html/living.test.ts`): `a page with a living picture
carries the live runtime once; one without carries none`, `the photo and the masks are files
the markup names, not data in the timeline`, `a single file holds the photo and the masks
inline`, `the live part of the photo follows a box the page fits it to`;
(`export/living-pptx.test.ts`): `a living picture is a looping clip that starts with the
slide`, `its poster is drawn as the picture shows: flipped, filtered and bordered`, `a see-through
photo stays a photo`, `in a group that is turned, faded or cut the photo stays; in a plain one it
plays`, `a panorama is at most 1920 px long, and a decorative picture stays marked so`, `the file plays it by itself, over and over, with its alternative text`, `a picture a
clip cannot stand for, or a browser without MP4, keeps the photo`, `grouped with a shape, the picture
keeps its clip, photo and masks`, `with a filter it keeps its clip and its own photo when something else
changes`, `a photo has its new loop length in the file`, `a clip with a new delay or resting frame is
made anew`, `the default motion opens living again, and a picture without motion gets none`, `where no
clip can be made again, the file keeps the one it has, with the new settings`;
(`packages/pptx-artboard/tests/living.test.ts`): `a clip with our mark opens as the living picture it
was made of`, `a clip without the mark, or whose video is another now, stays a clip`, `a living picture
that is a photo in the file keeps its settings and painted masks`, `a save keeps the clip, moved or
with another effect on the slide, and it still plays`, `with another photo it is saved as that photo,
living, without the old clip`, `the photo and the masks leave the file with the picture`;
(`agent/living-fields.test.ts`): `updateElement makes a picture living with its clock step, and
null removes both`, `a change keeps the painted masks and the loop length, and design read
names them only`, `addElement takes living, and a layer that does not exist is refused`, `the
field list explains it`.

Acceptance (`packages/artboard/src/export/video/living.test.ts`,
`packages/artboard/src/components/panels/living/export-picture.test.ts`, E2E
`e2e/web/living-photo.spec.ts`): `split marks a living picture as a clip that draws its own
frames`, `a living picture's frames come from the runtime at the output size`, `the frame at
t and at t + period are drawn from the same phase`, `the export of one picture makes a
one-page document of its frame`, `the export of one picture opens the Export dialog on its
frame with MP4 chosen`, `a living photo exports to MP4 whose first and last-plus-one frames
match`.

## 6. Phases

- **Phase 1 (this branch):** sections 1–5: model, runtime and every layer, the panel with
  brush, fill, freeze, Detect, horizon and sun, the three entry points, live preview and
  present, video/GIF/APNG/WebP export, stills elsewhere.
- **Phase 1b (built 2026-12-31):** the live runtime in exported HTML, the looping MP4 in
  PowerPoint, the ops for the assistant, the CLI and the MCP server (section 5).
- **Phase 2, built 2026-12-31:** the looping sound (4.5) and the clip in a `.pptx` read back (5).
- **Phase 2, built 2027-01-01:** depth from layers, without a model (3.3).
- **Phase 2, open:** depth fog, Docs/Sheets "insert as GIF" (not built on 2026-12-31: the panel
  works on the artboard's document only, so Docs would need a second panel; until then: Export as
  video or animation…, GIF, then Insert › Picture), an HTML embed snippet.
- **Not built: one GL context shared with the shader background.** All living pictures of a page
  already share one, and each shader background has its own. Measured 2026-12-31: a page with one
  shader background and six living pictures makes two contexts, one with four makes five. Chromium 151
  drops the oldest at the 17th, so only a page with 16 shader backgrounds and a living picture
  loses one; Firefox 153 lost none with 19. Sharing would save one context of 16.
- **Not planned:** a "code layer" element (dropped by the owner), ADE20K/SegFormer weights.
