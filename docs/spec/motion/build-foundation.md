<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: build order, the foundation and batch 1

Part of [motion.md](../motion.md).

## 9. Build order

### 9.1 Foundation (before any new effect)

1. `packages/motion`: `sample` and `MotionFrame`, the easing set with closed-form springs
   and `on-twos`, seeded noise, text segmentation (`Intl.Segmenter`, the no-split scripts),
   depth inference, the timeline the player already builds (auto and click groups) plus
   `loop`, `hover` and `scroll` triggers. **Built** in `packages/artboard/src/animation`
   (9.6), except text segmentation (with the first text effect).
2. The player switches from CSS keyframes to `sample` with one clock (live DOM renderer;
   WAAPI keyframes for transform-and-opacity effects); the kept effects re-implemented
   with identical looks (their tests stay green). **Built**: every effect plays as Web
   Animations from compiled keyframes; golden tests pin the old looks.
3. Reduced motion and the app's Motion setting; static exports at the final state (they
   already are; a test pins it); the exported runtime's per-effect serialisation and size
   budget. **Built**, except the setting's control (it needs translations).
4. The model fields (1.9) in `types.ts`, the validator and `.glad` round trip. **Built**.
5. The frame renderer for video export uses the same `sample` (the video export task in
   TODO.md); every effect gets a seek test. **Built** (2026-10-21, docs/spec/editors.md,
   Video and animated GIF export): the export samples each page's compiled timeline
   (`sampleTimeline`) at every frame time and composites layers rasterised once; page
   transitions are sampled by `transitionFrame` (`animation/transition-frame.ts`, from
   the registry's transitions, as `transitionAnimation` picks them). It draws the frame
   fields of 1.7 built so far; a field it does not draw is named in the export notice.

### 9.2 First effects (batch 1, about 30)

In this order, each with its PowerPoint fallback and reduced form:

1. **Depth and parallax:** `depth` inference, page camera (`drift`, `push-in`, `pull-out`),
   `depth-parallax` (2.5D with cut-outs), `parallax-push`, `scroll-parallax`.
2. **Website runtime:** `scroll-reveal` (replacing the current observer with the section
   rules), hover (`hover-lift`, `hover-zoom`, `hover-fill`, `hover-underline`), the pause
   toggle, website Present.
3. **Drawing lines:** `draw-on`, `line-boil`, `underline-draw`, `highlighter`,
   `route-draw` with follower and `sync` (timelines are in 36 templates and many pages).
4. **Masks and pictures:** `wipe` directions, `text-rise`, `iris`, `diagonal-wipe`,
   `blinds`, `torn-reveal`, `focus-in`, `colour-in`, `ken-burns`, `polaroid`, `film-develop`,
   `spotlight`, `light-sweep`.
5. **Numbers and text:** `count-up` (exists), `odometer`, `flip-board`, `decode`,
   `text-blur`, `text-pop`, `typewriter` with caret, `track-in`.
6. **Springs and handmade:** `rise`, `scale-in`, `drop`, `squash-pop`, `stop-motion`,
   `stamp`, `tape`, `cutout-drop`.
7. **Material reveal engine** with the patterns of the biggest families first: `ink-roll`
   (relief 434 templates), `brush-reveal` (gouache 615, oil, folk, signage), `hatch-in`
   (pencil 342, intaglio 166), `scribble-in` (pastel 202, chalk), `ink-bleed` (watercolour
   151, ink wash). Then the assembly signatures of the next biggest: `plate-register`
   (screen print 179), `layer-stack` and `fold-up` (paper layers 266), `grid-slide` and
   `grid-push` (swiss 213), `parts-reveal` (vector-flat 471), `chalk-write`, `neon-on`,
   `fan-reveal`, `blueprint-build`, `glass-focus`, `block-slam`.
8. **Transitions:** `parallax-push`, `brush-wipe`, `plate-slide`, `eraser-wipe`,
   `grid-push`.
9. **Loops:** `float`, `rotate-loop`, `heartbeat`, `sheen`.

With these, the top ten families by template count (photo, gouache, vector-flat, relief,
doodle-cartoon, pencil, pen-line, collage, paper-layers, swiss: 4,890 templates, 68 %)
have their full signatures, and the top fifteen (82 %) have theirs or a close stand-in.

### 9.3 Then

- **Batch 2:** (charts, orders, particles and ambient, `shape-morph` and the transitions
  built 2026-10-22, 9.10; the humour effects 9.8; map routes polish and the remaining
  material and assembly signatures open; the gallery effects 9.13) charts (`chart-grow`, `progress-fill`, `bar-race`), `card-flip` and
  `grid-ripple` orders, map routes polish, `confetti`, `fall-loop`, `twinkle`, `breeze`,
  `shape-morph`, the PowerPoint transitions (`page-curl`, `curtains`, `ripple`, `gallery`,
  `conveyor`, `cube`, `zoom-through`) and the signature transitions (`ink-wipe`,
  `torn-paper`, `press`, `pop-up-page`, `seam`, `shutter`, `pixel-dissolve`, `scroll-roll`,
  `whip-pan`), the remaining material and assembly signatures (built 2026-10-22, 9.17: `stitch`, `weave`,
  `halftone-develop`, `dab-in`, `spray-in`, `pixel-resolve`, `paint-fill`, `key-block`,
  `tile-flip`, `lead-light`, `pattern-grow`, `cut-unfold`, `fold-unfold`, `scroll-unroll`,
  `pull-print`, `iso-build`, `backlight`, `glitch-in`, `crt-on`, `smear-in`, `stomp`), and
  the **humour families** (`window-drag`, `popup-slam`, `wordart-bounce`, `caption-slam`,
  `crash-zoom`, `annotate`, `tier-drop`, `chat-pop`, `danmaku`, `deep-fry`, `blink`,
  `rainbow-cycle`, `glitter`, `stuck-progress`, `hourglass`, `fireworks`, `cursor-trail`,
  `checkerboard`, `blinds-tr`, `newsflash`), so they are ready when the planned meme and
  parody templates land.
- **Batch 3:** `sticky-stack`, `pin-scrub`, `scroll-scrub`, `h-scroll`, `infinite-zoom`,
  `hover-tilt`, `marquee`, app transitions (`shared-axis`, `container-transform`,
  `fade-through`, `tap-press`), `carve`, `drip`, `build-up`, `mesh-drift`, `film-burn`.
  The scroll half is built (9.11): `scroll-scrub`, `pin-scrub`, `sticky-stack`, `h-scroll`,
  `hover-tilt`, `marquee`, `fixed-backdrop`, `scroll-theme`, `scroll-fade`, `scroll-value`
  and in-page links.
  The app and material half is built (9.12, 2026-10-22): `shared-axis`,
  `container-transform`, `fade-through` and `tap-press` (app exports and app Present play
  screen arrivals), `infinite-zoom` (a loop), `carve`, `drip`, `build-up`, `mesh-drift`
  and `film-burn` (a transition and an entrance).
- **Batch 4:** `shader-bg`, `turntable-3d`, `axis-morph`, `axis-lens`. **Built** 2026-10-22
  (9.14); the N-frame turntable and GLB models stay open.
- **Variable-font effects:** `axis-morph` (entrance:
  a text box's axes from → to, e.g. thin and narrow to heavy and wide over 1.25 s) and
  `axis-lens` (hover: the letters near the pointer swell). They animate `fontWeight`,
  `fontStretch` and `fontVariation`, which the text model, the rendering and the font
  site already carry (editors.md, Font width and variable axes; fonts.md, Italics and
  variable axes). PowerPoint and static exports show the final axes.
- **Auto-animate v2** can start with batch 1: families whose signatures are not built yet
  use their fallbacks (each signature's PowerPoint column is also its live fallback until
  built), and the tool re-runs as effects land (`--family`). **Built** (7.10).

### 9.4 What PowerPoint keeps

- **Kept exactly:** everything PowerPoint has today (fade, fly, zoom, wipe in four
  directions once `from` is written, the emphasis effects, exits, motion paths, the 11
  transitions, Morph, timings, clicks, by-paragraph builds, `advanceAfter`).
- **Kept approximately:** text effects as fly or fade by paragraph; material reveals as a
  wipe in their direction; assembly effects as fly or zoom; camera drift as motion paths on
  up to three layers; loops as repeating spin or pulse where those exist; transitions to
  their nearest PowerPoint transition.
- **New presets and transitions worth adding to the engine** (upstream edits with the
  `Modified by GladOffice.` line, each tested by opening the file in PowerPoint before it
  ships): entrance Float In, Split, Circle, Basic Swivel, Blinds, Checkerboard, Dissolve
  In; transitions Fly Through, Page Curl, Curtains, Peel Off, Origami, Ripple, Gallery,
  Conveyor, Cube (prism), Checker, Blinds, Newsflash.
- **Not kept:** loops without a PowerPoint equivalent, generated overlays (tape, dust,
  sparkles, followers), filters, scroll and hover, the camera beyond three layers. The
  export notice lists them; the elements are written in their final state.
- **Round trip (optional, later):** the original effect as a shape tag
  (`p:custDataLst` tags, which PowerPoint preserves) so a `.pptx` saved by GladOffice and
  reopened in GladOffice gets its motion back; PowerPoint itself plays the fallback.

### 9.5 Decisions on the open questions (2026-10-21)

Decided by the coordinator under the owner's standing authority; the owner may revise.

1. Websites outside the 60 % gate get hover states on links and buttons only.
2. v2 may replace a template's uniform placeholder transitions (the same transition and
   duration on every page); varied hand-set transitions are kept.
3. Presentation loops are allowed on title, section and closing slides only, subtle, and
   never on content slides.
4. Livestream-style templates loop continuously (the gaudiness is the point) and rely on
   the pause toggle; the other humour families stop after 5 s.
5. Exported websites of other families get no cross-page transitions; only the kitsch
   family uses one.

### 9.6 The foundation as built (2026-10-21)

**Where.** `packages/artboard/src/animation`, beside the model, the player and the exports
it drives:

| File              | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registry.ts`     | `MotionEffect`: id, kind, default duration and easing, params, `keyframes(ctx)` or `sample(p, ctx)`, `holds`, `reduced`, `pptx`, `video`                                                                                                                                                                                                                                                                                                                                                                               |
| `effects/<id>.ts` | One module per effect (directional variants share one: `fly.ts`, `fly-out.ts`, `media.ts`); `effects/index.ts` is the registry (`EFFECTS`, `effectOf`); `effects/transitions.ts` the page transitions                                                                                                                                                                                                                                                                                                                  |
| `easing.ts`       | The easing set (1.4): `easing(id)` as a function, `cssEasing(id)` for the browser, springs, `stepped` for on-twos                                                                                                                                                                                                                                                                                                                                                                                                      |
| `random.ts`       | `fnv1a`, `mulberry32`, `documentSeed(doc)`, `seedOf(docSeed, elementId, index)`, `valueNoise`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `frame.ts`        | `MotionFrame` (1.7, the built fields), keyframes with explicit ends (`withEnds`), `frameAt` (each property between the keyframes that set it, eased per segment as CSS does), `combine`                                                                                                                                                                                                                                                                                                                                |
| `depth.ts`        | `depthOf` (5.2) and `cover` (frames stay full)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `timeline.ts`     | `buildTimeline(page, { width, height, seed })`: the auto and click groups as before, every step compiled (`compileEffect`: keyframes, CSS easings, the target's own opacity, `hold`, `add`, reduced form), plus the groups that run on their own (`camera`, `loops`, `hover`, `scroll`); `pageContext(doc, page)`                                                                                                                                                                                                      |
| `sample.ts`       | The sampler: `samplePage(page, t, opts)` and `sampleTimeline`: each animated element (`id`, or `id#paragraph`) as a frame with `visible`, `base` opacity and count-up `text`; `opts.clicks` (when each click group started), `opts.scroll`, `opts.hover`, `opts.motion`, `opts.final` (the static state, 1.6)                                                                                                                                                                                                          |
| `player.ts`       | `artboardPlayer(root, timeline)`: one clock (`time`, `seek`, `resume`); `playAuto` resolves when the automatic sequence ends on that clock (after a seek and resume too), at once when the show is cancelled, finished or reset; each step's keyframes as Web Animations started from that clock (fill both; the camera and scroll with `composite: 'add'`), count-up text each frame, timers for end states; `animations(step)` for the hooks. Present mode, the Animate panel's preview and every HTML export run it |
| `reduce.ts`       | `reduceTimeline(timeline, level)` (1.5) and `motionLevel()`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `hooks.ts`        | Scroll and hover for exported websites and apps (6.2, 6.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `keyframes.ts`    | The page transitions' CSS, generated from the registry; `transitionAnimation(effect, duration, level, seed)` (`random` picks from the seed)                                                                                                                                                                                                                                                                                                                                                                            |

**One engine, three players.** The compiled timeline is the single source: the sampler
interpolates its keyframes with `easing.ts`; the browser plays the same keyframes with
the same CSS easings. Effects carry no code into an export: their keyframes travel in the
page's timeline JSON, and the export inlines only the player, the reduction and (sites
and apps) the hooks, each serialised with `toString()`. Composition follows the browser:
for each property the animation started last wins, the camera and scroll parallax add
their move. One change from the first player: an element with two effects running at
once plays both (the first player's second CSS animation replaced the first).

**Not migrated.** Morph (`morph.ts`) still tweens between the two slides' boxes with its
own Web Animations; it moves into the sampler with the transitions of batch 2. Reduced
motion plays it in 200 ms, off not at all.

**Budgets** (1.8, measured 2026-10-21). The exported runtime (player, reduction, hooks) is
3.7 KB gzip unminified, 2.9 KB minified, (budget 14 KB, a test); the initial JS of the app is unchanged.
Measured again 2026-11-13, with the pieces, the material masks, the segmenter and the scroll
module it now carries: 11,576 bytes gzip minified with esbuild (the build's targets), as it
ships and as the budget tests now measure it (`runtimeSize`, `animation/runtime-size.ts`;
the same sources unminified, as `toString()` gives them in a test, are 14,333 bytes, which
the tests measured until then); the budget stays 14 KB (14,336 bytes). Acceptance
(`animation/runtime-size.test.ts`): `the runtime is measured minified with esbuild, then
gzipped, within 14 KB`
(`tools/check-web-build.mjs`: 75.1 KiB Brotli; the engine is in the lazy editor and the
export). Thirty elements flying in at once in headless Chromium play at the frame rate the
browser's own Web Animations of them get (50–54 against 52 fps on a loaded machine with
software rendering; 60 when idle), with 0.03 ms of script a frame and no layout while they
play (E2E, `thirty elements animate at 60 fps without layout`, which compares the two).
The test measures while every element moves: from the start until 100 ms before the first
element ends (its least delay + duration), when it clears the player's timers, so the count
holds one layout as the motion starts and none of the end cleanup (each end cancels its
animation, one layout each); read after a wall-clock 1.5 s, a loaded machine counted 5–9
ends (2026-11-15).
Each run starts on a settled page: a run that starts while the one before it is still
drawing gets 10–15 % fewer frames in headless Chromium whichever animates, so the test
waits through an idle run before each of them. A simple entrance animates only what it
moves: a fly or a rise `translate` and `opacity`, a fade `opacity`, a zoom `scale` and
`opacity`, a wipe `clip-path`; never `filter`, `transform` or a clip it does not use
(`a simple entrance animates only the properties it moves`).
Scale and rotation of thirty elements cost more frames than moves in software
rendering, the browser's own animations alike.

**Adding an effect** (batch 1 and later):

1. Spec first: the effect's row in section 2 (params and defaults, reduced form,
   PowerPoint, video) and its acceptance names.
2. An element effect's id goes into `AnimationEffect` (`types.ts`), the `.glad` parser's
   `EFFECTS` (`export/gladoffice-file.ts`) and the validator's `ANIMATION_EFFECTS`
   (`packages/artboard/src/template-rules/validate-rules.mjs`); a camera move into `PageCamera.move`
   (the same three places).
3. `effects/<id>.ts` exports a `MotionEffect` and `effects/index.ts` lists it:
   - `keyframes(ctx)`: frames relative to the element at rest; a property missing at 0
     or 1 is at rest there (as CSS reads `from`/`to`); give both ends of a clip. The
     easing applies to each segment unless `curve` (the whole run, motion paths);
   - or `sample(p, ctx)` for procedural motion: `p` is already eased; pure (`ctx.seed`,
     `random.ts`, never the clock or `Math.random`); the browser plays it sampled at 60 fps,
     the last keyframe at exactly 1 (acceptance:
     `sampled keyframes end at exactly 1 for every length, so an exit does not come back`);
   - `easing`: an id of 1.4, a CSS easing, or a function of the element (typewriter's
     steps per character);
   - `holds` if its end state stays; `reduced` (`fade`, `final`, `none`); `pptx` (a preset
     of the engine with its side, `lossy` when PowerPoint plays something else, `null` for
     nothing: the notice lists it); `video` notes.
4. A frame property the engine does not draw yet (filter, mask, stroke, text segments):
   add it to `MotionFrame` and `REST` (`frame.ts`; numbers and number lists interpolate),
   to the player's `css()` (`player.ts`, which stays self-contained) and to `frameCss`
   (`keyframes.ts`).
5. Tests: a sampled look at a few times (`samplePage`), its reduced form, its PowerPoint
   mapping; the registry's determinism and purity tests cover it on their own.
6. The Animate panel lists an effect once it has a row in `animation/catalogue.ts` (its
   group, English label and description keys, preview sample and parameter controls;
   docs/spec/editors.md, Animate panel) and its keys are in the artboard dictionaries
   (English placeholders until translated). A test fails while a registered id has no row.

Acceptance (`animation/*.test.ts`, pptx-artboard `motion.test.ts`, templates
`motion-validate.test.ts`, E2E `motion.spec.ts`): `the kept effects sample as the first
player's keyframes did` (one per effect, and per transition), `a motion path follows its
path eased over the whole run`, `every effect returns the same frame for the same time and
seed`, `sampling frames out of order gives the same frames as in order`, `no effect reads
the clock or Math.random`, `springs are closed form and settled at their duration`, `on
twos holds each frame for 1/12 s`, `seek shows any moment again, paused, and resume plays
on from there`, `the camera starts with the page, adds to other motion and never holds up
the sequence`, `a loop starts after the automatic sequence and repeats`, `drift moves each
layer by its depth and keeps text still`, `parallax never shows a picture's edge`, `scroll
parallax moves by depth over the section and keeps far pictures in their frame`, `a static
export equals the page's final motion state`, `reduced: entrances fade in 200 ms with 40 ms
staggers; no transforms, no camera`, `off: everything at its end state at once`, `hover
states also show on keyboard focus`, `without scroll-driven animations, one scroll position
a frame sets the time`, `touch devices move half as far`, `drift writes one motion path
per depth layer, with the slide; edges and text stay`, `more than three depth layers: the
slide stays still and the notice says so`, `scroll parallax and loops are left out and
listed; a wipe keeps its side`, `the player, the reduction and the hooks fit the 14 KB
budget`, `a simple entrance animates only the properties it moves`, `the browser shows what
the sampler says` (E2E), `an exported website's parallax follows the scroll` (E2E), `thirty
elements animate at 60 fps without layout` (E2E).

### 9.7 Batch 1, part 1 as built (2026-10-21)

Items 1, 2, 3, 6, 8 and 9 of 9.2 (camera and depth, the website runtime, drawing lines,
springs and handmade, transitions, loops), on the engine of 9.6. Every effect is a pure
function of time and seed, has a reduced form, ends at the element as designed (static
exports draw that), and plays the same in present mode, the editor's preview and the HTML
export.

**Model.** The element effects below join `AnimationEffect`, the parser's `EFFECTS` and the
validator's `ANIMATION_EFFECTS`; `PageCamera.move` takes `drift`, `push-in`, `pull-out`
and `depth-parallax`; `TransitionEffect` takes `parallax-push`, `brush-wipe`,
`plate-slide`, `eraser-wipe` and `grid-push`; `ElementAnimation.sync` names the element
whose effect this one follows. The validator: a hover effect plays only on `hover`, a loop
effect (`float`, `rotate-loop`, `heartbeat`, `line-boil`) only on `loop`, and `sync` names
an element of the same page. `scroll-reveal` is not an effect id: it is how a website
plays its `auto` entrances (below).

**Parts.** Some effects move a part of their element rather than the whole of it. An
effect's `parts(ctx)` gives keyframes per part, played with the step's timing:

- `stroke` and `fill`: the element's own SVG geometry (lines, connectors, shape outlines;
  not masks or definitions): `draw` (0–1) is the stroke drawn so far along its length
  (`stroke-dasharray` and `-dashoffset` from the node's own length), `fill` a factor on its
  fill opacity;
- parts the renderer adds for the effect, marked `data-motion-part`: `mark` (the text's
  runs carry a highlight or underline as a background image; `mark` is how much of it shows,
  in reading order across the lines), `tape`, `follower`, `sheen` and `hover-fill`.

The renderer (`MotionParts.svelte`, `animation/parts.ts`) draws every part in its final
state, so a static export shows it: the highlight, the underline and the tape stay; the
follower, the sheen band and the hover fill are not there at rest. A part's first frame
holds from the page's start until its step plays (an underline is not there before it is
drawn). The sampler reports a part as `id@part`.

New frame fields: `lift` (a drop shadow below a lifted element, px), `plates` (two
misregistered colour plates offset by dx, dy px), `draw`, `mark`, `fill` (above) and `boil`
(the hand-drawn boil's frame). Squash and stretch uses the humour effects' `squash` and the
clip polygon their `polygon` (9.8). Every field that draws through CSS `filter` (theirs:
blur, saturate, contrast, hue; these: lift, plates, boil) is composed into one filter, in
the player and in the transitions' CSS alike. Parts (here) and pieces (9.8) coexist: a
step may have both.

| Id                | Built as                                                                                                                                                                                                | Reduced | PowerPoint                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------- |
| `rise`            | fades in rising `distance` 24 px (at a 1080 px short side, scaled with the page), `settle`, 560                                                                                                         | fade    | fade (listed)                               |
| `scale-in`        | from `from` 0.92, fading in, `spring-gentle` (1010)                                                                                                                                                     | fade    | zoom (listed)                               |
| `drop`            | falls `height` 60 px (scaled) and bounces above its place (`spring-bouncy`, 1530), a seeded turn of ±3° to none, its shadow closing in; `from: 'edge'` slides in from the nearest edge                  | fade    | fly in from the top (listed)                |
| `squash-pop`      | grows from nothing on `spring-bouncy`, stretched along its growth by `k` × its speed (1.4), volume kept                                                                                                 | fade    | zoom (listed)                               |
| `stop-motion`     | the entrance `of` (`rise`) at 12 fps (8 with `on-threes`), a seeded `jitter` of ±1.5° and ±1 px per held frame, none on the last                                                                        | fade    | fade (listed)                               |
| `stamp`           | 360 ms: from 130 % with a seeded turn of 4–8° either side, lands at 120 ms, then spreads 1.5 % and settles; the ink texture and the page shake are not built                                            | fade    | zoom (listed)                               |
| `tape`            | 700 ms: the element drops a little on twos with a seeded turn; one or two tape strips (seeded corners, from the element id; `color` at 60 %) slap on at 60 %                                            | fade    | fade, tape left out (listed)                |
| `cutout-drop`     | 900 ms on twos: falls, flutters twice (seeded side, dying away), its shadow tightening as it lands                                                                                                      | fade    | fly in from the top (listed)                |
| `draw-on`         | lines, connectors and shapes: the stroke draws over the first 80 %, then the fill fades in; drawn line kinds (filled outlines) and other elements wipe from their start; `glide`, 1000                  | final   | wipe from the left (listed)                 |
| `line-boil`       | a loop of `frames` 3 at `fps` 10: an SVG turbulence displacement of `amount` 1.5 px, one seed per frame                                                                                                 | none    | left out (listed)                           |
| `underline-draw`  | the runs' underline draws from the start, `style` straight, double, hand, stitch or chalk, `width` 0.06 em, `reveal`, 500                                                                               | final   | the runs underlined, no animation (listed)  |
| `highlighter`     | a marker stroke (`color`, `opacity` 0.35, `skew` −2°, a rough end) sweeps behind the runs in reading order, `reveal`, 600                                                                               | final   | the runs highlighted, no animation (listed) |
| `route-draw`      | the stroke draws at the head of a `follower` (`dot` or `pin`) riding it, `glide` over the whole run, 1600; nodes follow with `sync`                                                                     | final   | wipe from the left, follower left out       |
| `float`           | loop: drifts ±6 px up and down (seeded side first), 5000                                                                                                                                                | none    | left out (listed)                           |
| `rotate-loop`     | loop: one turn per 20 s; `steps` ticks in twelve                                                                                                                                                        | none    | left out (listed)                           |
| `heartbeat`       | loop: a double pulse (1.12, 1.08) and rest, 1200                                                                                                                                                        | none    | left out (listed)                           |
| `sheen`           | a light band (`band` 14 %, `angle` 25°) sweeps across once, 900; on a loop, every period; on text it lights the glyphs line by line (9.18)                                                              | none    | left out (listed)                           |
| `hover-lift`      | rises 6 px, its shadow deepening                                                                                                                                                                        | none    | left out (listed)                           |
| `hover-zoom`      | scales 1.05 inside its own frame                                                                                                                                                                        | none    | left out (listed)                           |
| `hover-fill`      | a fill (`color` at `opacity`, a 16 % dark tint by default) comes in from the side the pointer entered by (from the left on focus), under the element's text (9.32); the text colour does not invert yet | none    | left out (listed)                           |
| `hover-underline` | the runs' underline draws from the left and leaves to the right                                                                                                                                         | none    | left out (listed)                           |

Hover effects take 160 ms in and 240 ms out with `settle` (a spring would bounce on the way
back).

**Camera.** `push-in` (`amount` 0.05) and `pull-out` (0.06 → 0): the page scales about its
focus (the centre of its largest cut-out, else its largest picture, else the page's
centre); each element by `1 + amount × (1 + 0.2 × depth)`, at most 6 %, and moved so it
scales about the focus; fixed elements stay. Same time as `drift`, `glide`. PowerPoint:
left out and listed (5.4). `depth-parallax` is the 2.5D photo as a camera move: `drift`
with only pictures moving (text, shapes and ornaments stay unless their `depth` is
written: 7.14's scenes), `amount` 0.01 per unit of
depth, so a cut-out at +0.5 and its ground at −0.6 part by 1.1 % of the page width; the
ground pans inside its frame. PowerPoint: one path per layer, as `drift`. Depths come from
the document (`depth`); `cutoutDepths(page, isCutout)` (`depth.ts`) infers them from the
image library's cut-out flags for whoever writes them (auto-animate v2, 7.2 step 8): a
cut-out +0.4, a cut-out over a larger picture holding its centre +0.5 and that picture
−0.6; the templates package reads the flags from `assets/library.json`
(`libraryCutout`).

**Stroke length.** A stroke draws with `stroke-dasharray: L 2L` and an offset from `1.01 L`
to 0, `L` the stroke's length (9.36: undrawn, the dash lies wholly before the path's
start). A shape's outline is drawn in a 0–100 box with a non-scaling stroke, whose dashes
are in page px while the browser's `getTotalLength` is in the box's units, so its stroke part carries its length in page px (`StepPart.len`, the
outline's pieces without the jumps between them); before the 2026-10-22 review a shape's
stroke (a dashed route most visibly) showed as long dashes before and while it drew. An
outline of several pieces (subpaths) draws them one after another along their total
length: the dash pattern starts again on each piece, so `ShapeBody` draws each piece of a
drawn-on outline as its own path (`data-motion-part="piece-k"`, the outline itself keeping
the fill) and compiling gives each its part, drawn while the whole stroke's draw passes
over it (`pieceParts`). **Dashed strokes** (2026-12-17): a shape whose outline has a dash
pattern (`strokeStyle` dashed, dotted or dash-dot, or `strokeDash`) keeps it while it draws.
It draws by pieces even when it is one piece (`dashedDraw`, utils/outline.ts): `ShapeBody`
strokes the whole outline with its pattern under a mask of its pieces (white, solid, 2 px
wider, the shape's caps and joins), and the pieces' draw dash is played in the mask, so the
head reveals each dash where it lies at rest, in the player and the HTML export alike. The
video compositor strokes the pieces' draw dash, then the patterned outline over them
`source-in`, then the fill under (`stroke-draw.ts`). PowerPoint's Route draw and Draw on are
wipes of the shape, which keep its dashes. Before, the draw's own dash replaced the pattern,
so a dashed route drew solid and showed its dashes only once drawn. Lengths along a path leave out the jumps between pieces
(`pathPoints`, as the browser's `getPointAtLength`; arcs, `A`, are followed along the
ellipse, 9.36; smooth curves, `S` and `T`, mirror the last control point as SVG does, so a
route written with them has its length on the page: video gaps, 2026-11-19), so a route's follower and synced nodes keep the same pace. A piece that
starts with a relative move keeps the whole outline as one.

**Draw range (video gaps, 2026-11-18).** Draw on takes `direction` (`forward` from the
stroke's start, `reverse` from its end, `center` from the middle of the range outwards)
and `from`, `to` (0–1, the stretch of the stroke that draws, as fractions of its length;
0 and 1 by default). A stroke part's frame then carries `drawFrom` beside `draw`: the
stroke shows from `drawFrom × L` to `draw × L`. With `t` the eased progress of the
stroke's run and `r = to − from`, forward shows `[from, from + r·t]`, reverse
`[to − r·t, to]`, center `[m − r·t/2, m + r·t/2]` (`m` the middle of the range). The dash
is `stroke-dasharray: (draw − drawFrom)·L (3 − draw + drawFrom)·L` with the offset
`−drawFrom·L`, linear in both, so the browser's interpolation between keyframes is the
sampler's; a range of no length is the undrawn dash above (9.36: no round cap's dot). A
ranged stroke's keyframes are sampled per frame (`play` in `timeline-compile.ts`), not
eased by CSS, because its undrawn first frame is not of that form. Forward over the whole
stroke keeps the plain `draw` (the dash above), so documents drawn before are unchanged.
A range short of the whole stroke stays drawn as it ends (the step holds, as motion paths
do); still pictures of the page at rest (PNG, PDF, PowerPoint, the editor) show the whole
stroke. An outline of several pieces runs the range over their total length, each piece
drawing its share (`pieceParts`). The video compositor strokes the same dash
(`stroke-draw.ts`); PowerPoint keeps its wipe (the range and the direction are lost). The
parameters are written by the design ops (`addAnimation` params; guide animation) and,
in the Animate panel's Draw on options (owner decision 2026-11-18), by Direction (From
start, From end, Center: `forward`, `reverse`, `center`; From start by default) and
Start and End (percent of the length, 0 % and 100 % by default) under Fill after; a value
equal to its default is removed, so an untouched step is unchanged. Acceptance
(`components/panels/motion/MotionParams.test.ts`): `Draw on shows Direction, Start and End
and writes them as params`.
Acceptance: `draw-on at half its run draws half the line's length`, `draw-on from 0.2 to
0.8 draws only that stretch`, `draw-on reverse and center draw from the end and from the
middle`, `a ranged draw-on shows nothing before it starts`, `a ranged draw-on holds its
stretch once drawn`, `the compositor strokes a ranged draw as the player does`; Dashed
strokes: `ShapeBody draws a dashed outline under a mask of its drawn pieces`
(`components/canvas/MotionParts.test.ts`), `a dashed shape draws by pieces even as one
piece` (`animation/draw-on.test.ts`), `the compositor reveals a dashed stroke's pattern
through its drawn pieces` (`export/video/stroke-draw.test.ts`).

**Sync.** A step with `sync` starts with the first step of the named element in the same
group, plus its own delay; on a `route-draw` it starts when the head reaches the point of
the route nearest the step's element (`glide` inverted). The group is then re-ordered by
start time. A synced step's delay is still a link of the order's chain, so auto-animate
writes synced steps after the others, each with its offset as its delay: a route's nodes and
its destination mark sync to the route (offset 0), each node's labels to the node (+100),
a figure's bar to the figure (0). They therefore follow the eased head even when the page's
budget squeezes the sequence (2026-10-22 review). A document made from a template, a
copied or duplicated group and a duplicated page get new element ids; every `sync` naming
an element among them follows that element's new id (`remapSync`, `utils/pages.ts`;
`docFromTemplate`, `cloneElement`, `clonePageMappingIds`). Before 2026-11-14 the template's ids stayed in `sync`, the named element was
not found and the synced steps fell back to their order chain: a route's nodes showed before
the head reached them in the editor's preview, `render --time`, the MP4 and the HTML export
alike, while the template's own timeline had them right.

**Transitions.** Played on the new page as the kept ones are; the old page is not drawn.

| Id              | Built as                                                                                                                                                                                                    | PowerPoint    |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `parallax-push` | a push (`glide`, 1000); every element off the page plane travels by its depth on top (far 0.6×, near 1.25×), far pictures inside their frame, by at most a tenth of their width × their depth (zoom ≤ 1.2×) | push (listed) |
| `brush-wipe`    | a clip polygon with a ragged bristle edge sweeps from the left (`reveal`, 900)                                                                                                                              | wipe (listed) |
| `plate-slide`   | the page slides in with two colour plates offset, which lock into register (`settle`, 900)                                                                                                                  | push (listed) |
| `eraser-wipe`   | a clip with the eraser's rounded strokes sweeps from the left; the new page shows fully behind it (`glide`, 800)                                                                                            | wipe (listed) |
| `grid-push`     | six columns rise into place one after another, 60 ms apart (`settle`, 800)                                                                                                                                  | push (listed) |

The MP4 and WebM export draws these transitions from the same keyframes the show plays as CSS
(`transitionFrame`): the new page inside the clip polygon, filled nonzero, at the keyframes'
opacity, over the old page standing still. An eraser reveals the new page fully: `eraser-wipe`
animates only its clip, the new page at opacity 1 throughout (owner decision, 2026-11-16; it
faded in from 0.55 before, which read as a grey ghost of the next page). `grid-push` on two
pages with the same ground reads as blocks of the old page vanishing column by column, so the
motion checker warns (`same-ground-grid-push`, checker.md). Tests: `transitions-export.test.ts`
(each transition draws the show's clip polygon and opacity over the page before, cell by cell
through `planVideo`, `frameScene` and `drawFrame`; `eraser-wipe` shows the new page fully where
it has wiped).

**Websites: scroll reveal** (6.1, `animation/reveal.ts` `revealPlan`, the site runtime in
`export/html/shells.ts`). The runtime has no IntersectionObserver any more: one scroll read
a frame against the elements' places (measured on load and resize). An element starts when
its top passes 85 % of the viewport; it plays its section's choreography: delays relative
to the section's first revealed element, each at most 400 ms, the section within 1.2 s. An
element whose bottom is above the viewport before its turn appears at once in its final
state. Nothing hides again. Reduced motion, print and no JavaScript show everything.

**Pause toggle** (1.5). An exported website, app screen or design page with a loop gets a
small button (two bars, bottom right, keyboard reachable) labelled with the existing
`Pause` string in the document's language (the export loads that dictionary), pressed
while paused; it pauses and resumes every loop and is remembered per site
(`localStorage['gladoffice.export.motionPaused']`, ignored where storage is blocked).

**Not built** (TODO.md): the Animate panel's labels for all of these (translations),
`stamp`'s ink texture and page shake, `route-draw`'s `speed` and an element as follower,
`draw-on`'s `plotter` and `speed`, `hover-fill`'s inverted text, `highlighter`'s default
from the theme's accent (yellow until then), the SVG export's marks, the old page in
transitions, `underline-draw` as a PowerPoint shape with a wipe.

Acceptance (`animation/batch1.test.ts`, `reveal.test.ts`, `before-start-dom.test.ts`, `export/video/before-start.test.ts`, `utils/pages.test.ts`, pptx-artboard
`motion.test.ts`, templates `motion-validate.test.ts`, E2E `motion-batch1.spec.ts`):
`springs and handmade entrances end at rest`, `rise fades in while rising`, `stop-motion
holds each frame for 1/12 s and jitters by seed`, `draw-on draws strokes along their
length, then fills; other elements wipe`, `a part's first frame holds until its step
plays`, `the highlight, the underline and the tape stay in the final state`, `route-draw's
follower rides the head; synced nodes start when the head reaches them`, `every element synced to a route-draw stays hidden until the head reaches it`, `a node synced to a route-draw draws nothing in the video before the head reaches it`, `synced effects follow their elements' new ids in a document made from a template, a copied group and a duplicated page`, `push-in scales
the page about its focus within 6 %; pull-out ends at rest`, `depth-parallax moves only
pictures, a cut-out apart from its ground`, `cut-outs from the image library get their
depths`, `parallax-push moves each layer by its depth during the push`, `the new
transitions end at rest`, `loops repeat; sheen sweeps once`, `scroll reveal plays each
element once when it enters the viewport`, `elements scrolled past appear at once`,
`hover states also show on keyboard focus`, `continuous motion on an exported website has
a pause toggle`, `new effects are written as their nearest PowerPoint preset and listed`,
`highlight and underline are written as the runs' own`, `new transitions are written as
their nearest PowerPoint transition and listed`, `push-in and pull-out are left out and
listed`, `hover and loop effects play only on their trigger`.

### 9.8 The humour effects as built (2026-10-21)

The twenty effects of the humour families (3.12, the H rows of section 2 except `shake`,
`glow-up` and the camera's `descend`: the first two are built in 9.18) are built on the
foundation of 9.6, one module each under `effects/` (the three transitions in
`effects/transitions.ts`). Where the build differs from its row in section 2, this section
decides.

**What the engine gained for them** (each a general mechanism, not a special case):

- **Frame fields:** `blur` (px), `saturate`, `contrast` and `hue` (degrees), played as one
  CSS `filter` (all four functions in a fixed order, so the browser interpolates them);
  `squash` (vertical scale with the horizontal its inverse, so volume is kept, 1.4);
  `polygon` (a `clip-path: polygon()`, a flat list of x y pairs in % of the box; give both
  ends, with the same number of points); `shake` (a page offset in px: the player moves
  the page's root with it, added to the root's own place; the sampler reports it on the
  element's state).
- **Pieces** (`MotionEffect.pieces(ctx)`, `Step.pieces`): generated overlay parts that
  are not in the document: a `dot`, a four-point `spark` or a `ghost` (a copy of the
  element, inert and without its videos and sounds), each with its box from the element's top-left corner, a colour and its own
  keyframes on the step's clock. The player puts them beside the element (siblings, so
  they show while the element waits hidden), plays them on the same clock and removes
  them when the step ends, on seek, cancel and finish; the sampler returns their frames
  (`ElementState.pieces`). Static exports never show them (1.6). At most 64 pieces an
  element.
- **Stepped by default:** `MotionEffect.fps` (12 `on-twos`, 8 `on-threes`) steps an
  effect unless the element names another easing.
- **Loops that stop:** an effect's `stop` parameter (ms) ends a loop after the whole
  periods that fit in it (`Step.reps`); `stop: 0` loops until the page leaves. The humour
  loops default to 5000 (9.5); a livestream template writes `stop: 0` and relies on the
  pause toggle (1.5), as `danmaku` does by default.
- **One effect per paragraph:** `MotionEffect.paragraphs` plays a text box's effect on
  each of its paragraphs as its own step (a By Paragraph build, also as a loop), with
  `ctx.part` (`index`, `count`) and the paragraph's text.
- **As a loop:** `ctx.loop` tells an effect it plays with the `loop` trigger
  (`wordart-bounce` then plays its wave instead of its entrance).
- **Websites:** an exported website plays its loops (they start with the page);
  `cursor-trail` is a hover step the hooks (6.2) hand to its own module (`trail.ts`,
  `motionTrail`), which only a page with a cursor trail carries (moved out of the base
  runtime in the 2026-10-22 review, to keep it within its 14 KB).
- **Transition CSS on demand:** an HTML export carries the keyframes of the transitions
  its pages use only (the checkerboard's are 10 KB).

**Decisions where the build differs from section 2:**

- `wordart-bounce` moves the text box as one (a drop with a bounce, the hue swept from the
  far side of the wheel) until text segmentation lands (1.9, `split`); its rainbow
  gradient is the template's own text fill. Played as a loop it is the slow wave and the
  hue cycle (`wave` 0.2 em as 10 % of the box height, `cycle` 4000). PowerPoint: Bounce.
- `crash-zoom` is an entrance on the picture itself, not a page camera: the picture
  punches into `focus` (`fx` 0.5, `fy` 0.4 of the box, where faces are) inside its own
  frame (a clip keeps it there), 3 steps on threes with a blur on each jump, holds, and
  releases to rest (1.6). PowerPoint: zoom.
- `annotate` draws its own element: the red circle, arrow, underline or cross is a shape
  or line of the page (so a static export shows it), not a generated overlay. A circle is
  uncovered by a sweep around its centre from a seeded start angle (one stroke, a little
  past the start), with a boil of ±0.6° on twos; an arrow, an underline and a cross are
  wiped from `from` (left). PowerPoint: wipe from `from`.
- `tier-drop` and its wobble: `wobble: true` (the worst row) rocks ±4° on twos after
  landing. PowerPoint: Bounce, PowerPoint's own drop and rebound.
- `window-drag` starts from the side `from` (left), a quarter of the page away, on a
  seeded wobbly path. PowerPoint: fly in from `from`.
- `stuck-progress` is an entrance (the bar is hidden until it fills); `stuck: true` sits
  at 99 % until the effect ends. Played as a loop it fills again each period.
- `chat-pop`'s typing time is `typing` ± 200 ms, seeded; its dots are grey (`dots`,
  `#8e8e93`) at the bubble's lower corner on its side.
- `fireworks` draws its shells and sparks as pieces in the element's box (3 shells of 16
  sparks), not a canvas; shells launch at least 350 ms apart, so no more than three bursts
  fall in a second.
- `glitter` (12 sparks), `hourglass` (2 s a flip, three grains of sand) and the bursts take
  their colours from parameters (document colours, never chrome tokens).
- `cursor-trail` is a `hover` effect: stars follow a fine pointer over the element (put it
  on a full-page section for the whole page); none on touch, none under reduced motion.
- `danmaku` reads its box's paragraphs as the comments: the box is the band they fly in
  (its height split into `lanes`), each line enters at the page's right edge and leaves
  past its left at a seeded speed, in a seeded lane, staggered by `density`. The period
  is the element's time or, if longer, what the slowest line (`speed` − 40 px/s) needs to
  cross the page in 95 % of it, so `speed` is kept (an 8 s period capped every crossing
  before the 2026-10-22 review); with a `stop`, the period is at most the stop (or the
  element's time, if longer), so the loop still ends within it.
- The three transitions: `checkerboard` (8 × 6 cells, the second half of each row's cells
  after the first), `blinds-tr` (6 bars growing down) and `newsflash` (two turns from the
  centre) play in present mode and every export; PowerPoint gets the nearest transition
  the engine writes (dissolve, wipe and zoom) and the notice lists the page's transition,
  until the engine writes Checker, Blinds and Newsflash (9.4). `random` never picks them.

**Flash safety.** A test samples every humour effect at 120 frames a second for 6 s on
many seeds and counts opposing luminance changes of 10 % or more (opacity times brightness
and contrast): no more than three flashes in any second. `blink` caps its `rate` at 3 Hz,
`deep-fry` its `pulse` at 3 Hz.

Acceptance (`animation/humour.test.ts`, pptx-artboard `motion.test.ts`, templates
`motion-validate.test.ts`, E2E `motion-humour.spec.ts`): `a dialog slams in three frames
and shakes twice`, `a caption slams and the page shakes for four frames`, `a window is
dragged in on threes with fading trail copies`, `crash zoom punches into its focus inside
the frame and releases`, `annotate draws a circle in one sweep from a seeded start`,
`tier drop falls from above the page, squashes and settles; the worst row wobbles`, `chat
pop types for a seeded time, then pops from its side`, `danmaku flies each paragraph right
to left in seeded lanes`, `deep fry pulses and jitters on threes`, `blink is on at rest
and at its end`, `rainbow cycle turns the hue once a period`, `glitter twinkles seeded
sparks over the element`, `stuck progress jumps to 99 %, holds, then fills`, `the
hourglass flips every 2 s with falling grains`, `fireworks burst seeded shells inside the
element's box`, `wordart bounces in, then waves and cycles its hue as a loop`, `humour
loops stop after 5 s unless stop is 0`, `no humour effect flashes more than three times a
second`, `reduced: humour entrances fade; loops, shakes and pieces are off`, `pieces are
placed beside the element, play on the clock and are removed`, `the page shakes with
caption slam`, `cursor trail follows a fine pointer on websites only`, `the kitsch
transitions play and export as their nearest PowerPoint transition`, `humour effects
export as their nearest presets and the notice lists them`, `cursor trail is a hover
effect` (validator), `humour effects play in a deck and an exported website` (E2E).

### 9.9 Batch 1, part 2 (items 4, 5 and 7) as built (2026-10-21)

Masks and pictures, numbers and text, and the material reveal engine with the assembly
signatures. Every effect is one file under `animation/effects/` (the material patterns
share `material.ts`); where a row of section 2 and this table differ, this table is what
is built.

**Three runtime pieces** beside the player, each self-contained (serialised with
`toString()`), each in an export only when one of its pages uses it:

- `pieces.ts` (`artboardPieces`): what one element node cannot do alone. **Segments**
  wrap the element's own text nodes in spans for the run of the effect and put the very
  same nodes back afterwards (the editor's text keeps its identity; nothing is left
  behind): words in `white-space: nowrap` spans, graphemes as inline blocks inside them,
  lines found by measuring the words once when the effect starts (a layout read before
  the animation, never during it). Each segment plays the effect's per-segment keyframes
  as Web Animations, staggered; a **strip** (odometer, flip-board, decode) is a column of
  characters in a clipped cell over the grapheme, which is transparent meanwhile.
  **Parts** are the element's own parts: a group's children, else an inline SVG's
  drawable children (a picture whose source is an SVG file is not inlined yet: it plays
  whole). **Overlays** are generated absolutely placed children styled by CSS (a light
  band, a grid, construction lines, a backdrop filter), removed when the effect ends; the
  generated pieces of 9.8 (dots, sparks, copies) are another mechanism. **Masks** come
  from the material engine as a sprite of thresholded frames (a canvas, made once per element, size and seed, then cached); the
  element's own animation steps `mask-position` through them. `track-in` and
  `glass-focus` animate the element's computed letter spacing and backdrop filter from
  wider and from none to what they are.
- `material.ts` (`materialMask`): the material reveal engine (2.6). A pure function of
  pattern, seed, mask size and parameters that returns an arrival map (each mask pixel's
  time of arrival, 0 to 1); a frame at progress `p` shows the pixels with
  `alpha = clamp((p·(1 + s) − arrival) / s)`, soft edge `s` 0.08, so every pattern reaches
  full coverage exactly at `p = 1`. Masks are at most 160 px on the long side and half the
  element's size; the sprite has one frame per 1/15 s, 6 to 24 frames.
- `segment.ts` (`segmentText`): text segmentation with `Intl.Segmenter` (words, graphemes;
  without it, spaces and code points). Punctuation stays with the word before it; opening
  brackets and quotes, currency signs, ¿ and ¡ go with the word after them. A word
  in a script that shapes across letters (Arabic, Syriac, Thaana, N'Ko, the Indic scripts,
  Sinhala, Tibetan, Thai, Lao, Khmer, Myanmar, Mongolian) is never split into graphemes;
  segments play in logical order, so right-to-left text starts at its right.

Text effects take the effect's `duration` as the whole run: a segment plays for
`max(duration × share, duration − stagger × (n − 1))` and the stagger shrinks so that the
last segment ends with the effect (1.2: a text block in 900 ms).

**Budget.** At most two material masks play at once on a page; a third (and later) falls
back to a `wipe` from the same side with the same timing (`buildTimeline`). Where a mask
cannot be drawn (no canvas, no CSS masks), the runtime plays the same wipe.

| Effect            | Params (defaults)                                                        | Built as                                                                                                                                                                                          | Reduced | PPTX (notice when lossy)     |
| ----------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------- |
| `iris`            | `x` 50, `y` 50 (% of the box), `reveal`, 1000                            | `circle` clip from the point to the farthest corner                                                                                                                                               | fade    | zoom, lossy                  |
| `diagonal-wipe`   | `angle` 30, `from` left, `reveal`, 1000                                  | polygon clip with a slanted edge                                                                                                                                                                  | fade    | wipe from `from`, lossy      |
| `blinds`          | `slats` 8, `axis` horizontal / vertical, `stagger` 40, `reveal`, 900     | one polygon clip of all slats                                                                                                                                                                     | fade    | Blinds, lossy                |
| `torn-reveal`     | `from` left, `tooth` 14, `reveal`, 1000                                  | polygon clip with a seeded torn edge; fibres: a light jagged band riding the edge (overlay)                                                                                                       | fade    | wipe from `from`, lossy      |
| `focus-in`        | `blur` 14, `brightness` 1.15, `settle`, 900                              | filter                                                                                                                                                                                            | fade    | fade, lossy                  |
| `colour-in`       | `from` grayscale / sepia, `flood` none / left / centre, `settle`, 1200   | filter; a flood is a backdrop-filter overlay that uncovers the colour                                                                                                                             | fade    | fade, lossy                  |
| `ken-burns`       | `scale` 1.08, `pan` 3 (%), `x` / `y` focus (seeded side), `glide`, 14000 | out and back in one period, scaled and clipped inside its own box                                                                                                                                 | none    | nothing (static)             |
| `polaroid`        | 1600 (the drop takes the first 500 ms)                                   | drops 40 px with a 3° seeded turn in the first 500 ms; the picture develops from milky grey-green; the frame is the template's own (no generated frame: a static page must equal the final state) | fade    | fade, lossy                  |
| `film-develop`    | 1800                                                                     | brightness from 3 (shadows first) with a red safelight tint fading out                                                                                                                            | fade    | fade, lossy                  |
| `spotlight`       | `x` 50, `y` 45, `feather` 30, 1400                                       | a soft radial mask growing from the point                                                                                                                                                         | fade    | fade, lossy                  |
| `light-sweep`     | `angle` 20, `band` 18, 1100                                              | brightness from 1.6 plus a screen-blended band overlay                                                                                                                                            | fade    | fade, lossy                  |
| `text-rise`       | `split` line, stagger 90 (words 60), `reveal`, 800                       | segments rise from 115 % of their height inside a clip                                                                                                                                            | fade    | fly in from bottom, lossy    |
| `text-blur`       | `split` word, `blur` 10, stagger 60, `settle`, 600                       | per-segment blur and fade                                                                                                                                                                         | fade    | fade, lossy                  |
| `text-pop`        | `split` word, `from` 0.6, stagger 50, `spring-bouncy`, 900               | per-segment scale (sampled spring) and fade                                                                                                                                                       | fade    | zoom, lossy                  |
| `typewriter`      | `caret` off                                                              | unchanged without `caret`; with it: graphemes appear one by one, a 2 px caret follows and blinks, typing ends 400 ms before the effect                                                            | fade    | wipe, lossy                  |
| `track-in`        | `from` 0.3 (em), `settle`, 900                                           | the text's letter spacing from wider to its own, fading in                                                                                                                                        | fade    | fade, lossy                  |
| `odometer`        | `turns` 2, `settle`, 1400                                                | a digit strip per digit; each column to the left turns once less                                                                                                                                  | fade    | fade, lossy                  |
| `flip-board`      | `flips` 4–7 seeded, `flip` 70 ms, 900                                    | a character strip per grapheme stepping through seeded characters, each flip a vertical squash                                                                                                    | fade    | wipe, lossy                  |
| `decode`          | `stagger` 30 (locking), 900                                              | a character strip per grapheme cycling seeded characters of the text's own script every 50 ms, locking from the start                                                                             | fade    | wipe, lossy                  |
| `chalk-write`     | `speed` 45 (ms a grapheme), 1200                                         | each grapheme wiped in along its width with a seeded wobble; no grain or dust yet                                                                                                                 | fade    | wipe, lossy                  |
| `neon-on`         | `flicker` dips 2–3 seeded, 900                                           | opacity dips (at most 3 a second) and a glow (drop-shadow in the text colour) that blooms and settles to none; `hum` not built                                                                    | fade    | fade, lossy                  |
| `ink-roll`        | `from` left, `passes` 2, 1800                                            | material mask: ragged brayer edge, speckle to solid in the second pass                                                                                                                            | fade    | wipe from `from`, lossy      |
| `brush-reveal`    | `strokes` 3, `edge` matte / impasto / dry, 1200                          | material mask: broad strokes along the long axis, dry-brush gaps at their tails                                                                                                                   | fade    | wipe, lossy                  |
| `hatch-in`        | `angle` 45, `layers` 2, `line` 3, 1400                                   | material mask: hatching, then cross-hatching, then full tone                                                                                                                                      | fade    | wipe, lossy                  |
| `scribble-in`     | `density` 1.2, 1200                                                      | material mask: a thick zigzag sweeping along the long axis                                                                                                                                        | fade    | wipe, lossy                  |
| `ink-bleed`       | `origins` 1–3 seeded, `ink`, 1600                                        | material mask: domain-warped distance from the origins; the darker wet rim is not built (masks are alpha)                                                                                         | fade    | fade, lossy                  |
| `plate-register`  | seeded offset 12–24 px, 1100                                             | the shared `plates` frame field (two colour plates as offset drop shadows, 9.7) slides from the offset into register with a last 1 px drift while the element fades in                            | fade    | fade, lossy                  |
| `layer-stack`     | `settle`, 700                                                            | settles from 6 % larger and 12 px higher, lifted (the shared `lift` field) and landing                                                                                                            | fade    | fade, lossy                  |
| `fold-up`         | `spring-gentle`                                                          | stands up from its bottom edge (vertical scale from 0.17) while its light comes up                                                                                                                | fade    | fly in from bottom, lossy    |
| `grid-slide`      | `axis` x, `units` 1 (1/12 of the page), `reveal`, 700                    | slides one unit, clipped to its own box, no fade                                                                                                                                                  | fade    | fly in on the axis, lossy    |
| `grid-push`       | `columns` 4, stagger 60, `reveal`, 800                                   | entrance form of the transition: columns of the element rise into place one after another (one polygon clip)                                                                                      | fade    | wipe from bottom, lossy      |
| `parts-reveal`    | `as` scale-in / stamp, `stagger` 40, 300 a part, 1200                    | parts (see above) scale in from 0.6 (stamp: down from 1.3 with a seeded turn) back to front                                                                                                       | fade    | fade, lossy                  |
| `fan-reveal`      | `pairs` 6, `stagger` 70, 900                                             | a fan clip opening from the bottom centre in mirrored pairs                                                                                                                                       | fade    | zoom, lossy                  |
| `blueprint-build` | 1600                                                                     | a hairline grid overlay (600 ms), construction lines overshooting the edges (900 ms), then the element fills (400 ms); overlays fade away                                                         | fade    | wipe, lossy                  |
| `glass-focus`     | `settle`, 700                                                            | rises 16 px and fades in while its own backdrop blur (the element's, or its first part's) grows from none; without one it only rises                                                              | fade    | fade, lossy                  |
| `block-slam`      | `from` nearest edge on its long axis, `reveal`, 600                      | slides in from beyond the page edge and stops, no fade                                                                                                                                            | fade    | fly in from that side, lossy |

**Measured** (2026-10-21, with 9.7 and 9.8 merged). The exported runtime with every
piece is 11.8 KB gzip unminified (the player, reduction and hooks 6.5 KB; pieces 3.8 KB,
the mask engine 1.9 KB, the segmenter 0.6 KB), under the 14 KB budget (a test); an
export without these effects carries none of them. Thirty elements with text rise, text blur, iris, diagonal wipe,
blinds, focus in and two material masks in headless Chromium: 60 fps when the machine is
idle (40–60 on a loaded one; clips, filters and masks are painted in software there),
4–5 layouts when the pieces mount and none while they play, 0.03 ms of script a frame;
mounting them (wrapping the text, drawing two mask sprites) takes about 40 ms once, at the
start of the step. The initial JS of the app is unchanged (75.2 KiB Brotli).

**Frame fields.** The effects reuse the fields of 9.7 and 9.8 where they mean the same
(`blur`, `saturate`, `contrast`, `hue`, `polygon`, `lift`, `plates`) and add `sy` (height
alone), `bright`, `gray`, `sepia`, `glow` (in the text colour), `spot` (a soft radial
mask) and `mk` (a mask sprite's frame). The player composes one CSS filter: brightness,
grayscale and sepia first, then 9.8's blur, saturate, contrast and hue-rotate, then the
drop shadows (lift, plates, glow) and the boil.

Static exports draw the page as designed, which every effect ends on (1.6); the
sampler reports a segmented effect's segments (`segments`), a mask's frame (`mk`) and
the filters, so the video frame renderer can draw them. Overlays are not in the sampler
yet (with the video export).

Acceptance (`animation/batch1b.test.ts`, `animation/material.test.ts`,
`animation/segment.test.ts`, pptx-artboard `motion.test.ts`, E2E `motion-b1b.spec.ts`):
`text splits into words and graphemes; shaping scripts stay whole; punctuation stays with
its word`, `each material pattern reaches full coverage exactly at the end`, `material
masks are identical for the same seed and size`, `a material reveal over budget falls back
to a wipe`, `every new effect ends at rest`, `segments are staggered so the last ends with
the effect`, `the reduced form of every new effect is a 200 ms fade`, `the new effects map
to PowerPoint's nearest preset and are listed`, `a wipe's side survives PowerPoint import`,
`the runtime pieces put the element's own text nodes back`, `the runtime fits the 14 KB
budget`, `effects play in a deck and in an exported site` (E2E), `thirty elements with
the new effects animate without layout` (E2E).
