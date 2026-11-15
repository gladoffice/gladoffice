<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: GladOffice's motion language for templates

Owner request, 2026-10-21 (TODO.md, the motion section: "all effects in, used well in templates"): template animations
that are designed and recognisably GladOffice's own, not generic fades. This document is the
design that drives two pieces of work:

- the **motion engine** (`packages/artboard/src/animation`, TODO.md, the motion engine item)
  and its effects;
- the **auto-animate choreographer** v2, which picks effects for each template from its
  styles, looks, roles and content, for about 7,200 templates in the animated categories.

It builds on what exists: the effect model in `packages/artboard/src/types.ts`
(`AnimationEffect`, `ElementAnimation`, `TransitionEffect`, `Page.advanceAfter`), the player
in `packages/artboard/src/animation/`, the Animate panel and the auto-animate v1 rules
(docs/spec/editors.md, Auto-animate and Count up, on `feat/auto-animate`), the PowerPoint
mapping (docs/spec/pptx-mapping.md, Animations), the style vocabulary (stylepick
`data/styles.json`, 1,097 styles in 15 groups; docs/spec/stylepick.md, Motion item) and the
template roles (docs/spec/template-semantics.md). Research decisions stand
(`anim-in-gladoffice.md`): no Remotion, no GSAP, no ffmpeg.wasm; video export with WebCodecs
and Mediabunny; every frame seekable, as HyperFrames' `seekFrame` is.

Status: design. The foundation (9.1) is built (2026-10-21, 9.6 says how and how to add an
effect); the effects of section 2 beyond the kept ones are not, except `scroll-parallax`
and the camera's `drift`. Auto-animate v2 is built (7.10): it chooses by effect id and
plays an id not built yet as its fallback. Section 9 orders the work; acceptance names in each section
become tests when that part is built (spec first, test first).

Contents:

1. Principles
2. Effect catalogue
3. Style signatures: motion families
4. Content choreographies
5. Camera and continuity
6. Website and app motion
7. Auto-animate decision rules
8. Ten storyboards
9. Build order

---

## 1. Principles

### 1.1 What motion is for

Every effect must do at least one of three jobs, and auto-animate must be able to say
which:

- **Guide the eye.** The order of appearance is the reading order the designer intended:
  the large picture, then the title, then what supports it. Motion never competes with
  what the speaker or the viewer is reading.
- **Reveal structure.** A timeline's rail draws before its nodes; a number counts to its
  value while its label waits; a list builds a line at a time; a comparison shows left,
  then right. Motion makes the relation between parts visible.
- **Give personality.** The way a thing appears says how it was made: a woodcut is
  inked by a roller, a cross-stitch is stitched, a risograph's colour plates slide into
  register, a neon sign flickers on. This is GladOffice's signature (section 3) and the
  reason templates do not all move alike.

An effect that does none of the three is decoration and is left out.

### 1.2 Restraint

- One signature moment per page. The family signature (section 3) is used on the page's
  hero element (the cover picture, the title, the chart); everything else uses the calm
  members of the deck's palette (section 7.5).
- Text is read, not watched: text effects finish within 900 ms per block, never loop
  (the humour families' WordArt and blinking text are the exception and stop after 5 s,
  1.8), never move once settled.
- Nothing moves forever on a page meant for reading. Loops are for video, stories,
  websites' hero bands and the humour families; at most three loops a page; loops on
  presentation slides only on title, section and closing pages.
- Backgrounds (`deco: ground`, `texture`), footers, page numbers, masters and the phone's
  status bar never animate (auto-animate v1 rule, kept). The camera may move a ground
  picture (Ken Burns, parallax); that is the camera, not the element.
- Speed reads as confidence. Prefer shorter durations with good easing to long ones.

### 1.3 Timing scale

Durations and delays come from this scale; effects state their defaults in its terms.

| Token     | ms         | For                                                                           |
| --------- | ---------- | ----------------------------------------------------------------------------- |
| `instant` | 0          | Reduced motion; hard cuts                                                     |
| `micro`   | 160        | Hover, press, focus, tap feedback                                             |
| `short`   | 320        | Labels, stat labels, captions, icons, a card's small parts                    |
| `base`    | 560        | Body text, cards, items, small pictures                                       |
| `title`   | 800        | Titles, headings, mask-rise lines, a stat's count-up start                    |
| `reveal`  | 1200       | Large pictures, rails and routes, charts, signature reveals of one element    |
| `scene`   | 1800       | A signature reveal of a page-sized picture (ink roll, plate register, stitch) |
| `ambient` | 6000–20000 | Ken Burns, camera drift, loops (one period)                                   |

Staggers: graphemes 24 ms (the whole word run capped at 600 ms), words 60 ms, lines 90 ms,
items in a collection 80–120 ms, units on a page 120–250 ms (auto-animate v1 delays).
Transitions: 500–900 ms; camera transitions (parallax push, zoom-through) 900–1200 ms;
app screen transitions 280–360 ms.

Per page:

- **Presentation:** the automatic sequence ends within 3.0 s (v1), a title or section
  page with a `scene` signature within 3.6 s, a timeline or route within 4.0 s; a click
  step within 1.2 s; at most three clicks (v1).
- **Video, mobile video, story:** the sequence ends within 45 % of the page's time
  (`advanceAfter`, section 4.18).
- **Post, banner, invitation, card, announcement:** the intro ends within 2.5 s, then the
  page is still (loops excepted, 1.2).
- **Logo:** within 1.5 s; a family signature logo within 2.4 s.
- **Website:** each section's reveal ends within 1.2 s of entering the viewport.
- **App:** a screen's entrance ends within 600 ms; transitions as above.

### 1.4 Easing set

Named easings, so effects and the Animate panel share one vocabulary. Every easing is a
pure function of progress.

| Id          | Definition                                                      | Use                                                      |
| ----------- | --------------------------------------------------------------- | -------------------------------------------------------- |
| `settle`    | `cubic-bezier(.22, 1, .36, 1)`                                  | Default entrance: fast, then settling                    |
| `reveal`    | `cubic-bezier(.16, 1, .3, 1)`                                   | Masks, wipes, large pictures, mask-rise text             |
| `glide`     | `cubic-bezier(.65, 0, .35, 1)`                                  | Camera, transitions, morph, route heads, scroll scrub    |
| `leave`     | `cubic-bezier(.55, 0, 1, .45)`                                  | Exits only                                               |
| `linear`    | identity                                                        | Loops' carriers, marquee, plotter pens, progress at 99 % |
| `overshoot` | `cubic-bezier(.34, 1.56, .64, 1)`                               | Pops, stamps landing, CTAs                               |
| `spring-*`  | damped oscillator, closed form (below)                          | Pop, squash, cards, app taps                             |
| `ink`       | `cubic-bezier(.12, .8, .2, 1)`                                  | Ink and water bleeding: a fast spread, a long tail       |
| `classic`   | `cubic-bezier(.2, .7, .2, 1)`                                   | The kept effects' curve (2.1), unchanged                 |
| `steps(n)`  | holds, as CSS `steps(n, end)`; n from 1 to 99                   | Dissolves, choppy windows, pixel effects                 |
| `on-twos`   | time quantised to 12 fps (`on-threes`: 8 fps), over any easing  | Stop-motion, hand-drawn, cut-out, kitsch                 |
| `flicker`   | seeded pattern of dips over a base easing (never > 3 flashes/s) | Neon, candle, CRT, livestream flash                      |

**Springs** are closed form, never simulated step by step, so any frame can be computed on
its own: `x(t) = 1 − e^(−ζωt) · (cos(ω_d t) + (ζω / ω_d) · sin(ω_d t))`, `ω_d = ω·√(1 − ζ²)`;
the effect's duration is the settle time `6.9 / (ζω)` (within 0.1 %), rounded to 10 ms.
Presets: `spring-gentle` (ζ 0.85, ω 8 rad/s, about 1.0 s), `spring-bouncy` (ζ 0.45,
ω 10, about 1.5 s, two visible bounces), `spring-snappy` (ζ 0.7, ω 18, about 0.55 s).
The decay envelope is at 0.1 % at the settle time; the position is within 0.2 % and the
last frame snaps to rest. A spring named as an element's `easing` is fitted to the
element's duration (an effect whose default easing is a spring defaults to its settle
time). CSS has no spring: the browser plays keyframes sampled at 60 fps. `on-twos` and
`on-threes` step the effect's own easing; the browser plays one keyframe per held frame
with `steps(1, end)` between them. Runtime pieces that play beside the keyframes (the
overlays of `torn-reveal` and `colour-in`, the letter spacing of `track-in`, the backdrop
blur of `glass-focus`, odometer columns, axes) keep the element's timing through a CSS
`linear()` easing (`runtimeEasing`: a spring sampled 40 times, stepped time held for each
frame); a browser without `linear()` plays them linearly (2026-10-22 review).
Squash and stretch (`squash-pop`) derives scale from the spring's velocity:
`sy = 1 − k·v`, `sx = 1/sy`, `k` 0.08 by default, so volume is kept.

### 1.5 Reduced motion

- The player reads `prefers-reduced-motion` and the app's own setting (Settings, Motion:
  follow system / full / reduced / off; stored like the theme, in
  `localStorage['gladoffice-motion']`; `motionLevel()` in `animation/reduce.ts`). The
  setting's control is not built yet (it needs translations); exported HTML follows the
  system setting. Video and GIF export do not follow either: a video always carries the
  full motion (docs/spec/editors.md, Video and animated GIF export).
- **The document chooses for its viewers** (9.26): the motion policy
  (`doc.motion.policy`: never, hover only, follow the system, always) decides what every
  live player plays: the HTML export of every kind, website and app Present, and the show
  of decks, designs, videos and stories. Follow the system (the default, and every file
  without the field) is the rule above; never plays the off level; hover only plays the off
  level but keeps the hover effects as designed (9.27); always plays full motion whatever
  the viewer's system asks, still within the flash limit below and with the pause toggle.
- **Reduced:** every entrance becomes an opacity fade of 200 ms, staggers 40 ms; no
  translation, scale, rotation, blur, masks or camera; loops, parallax, scroll scrubbing,
  marquees, cursor trails and screen shakes are off; count-up, odometer, flip-board and
  decode show the final text; draw-on and route draw show the finished line; transitions
  become a 200 ms fade (morph keeps its tween only at 200 ms). The stylepick motion
  option's `reduced` set (docs/spec/stylepick.md, Motion) is this rule.
- **Off:** the page appears in its final state; clicks still reveal click steps (a
  presentation's builds are content, not decoration).
- **Hover and focus stay at every level** (owner finding, 2026-11-03): reduced and off drop
  the hover effects, never the feedback. In a web export laid out by CSS every
  link and button keeps a hover and focus state: a link whose own hover does not play shows
  its kind's still default instead (`gl-o<kind>`, `linkCss`; docs/spec/editors.md, Semantic
  boxes and links): an underline, a 12 % tint on a button's fill, a card or picture that
  brightens instead of lifting or zooming, each at once, with no transition. Under `never`
  always, under `system` and `hover-only` when the viewer asks for reduced motion, never
  under `always` (its own hover plays). Acceptance (`export/html/semantic.test.ts`): `a link with a hover
of its own keeps a still hover when motion is off`, `no animation: a card brightens on
hover instead of lifting`; E2E (`e2e/web/flow-export.spec.ts`, Chromium): `with no
animation the shop shows at once and its links still answer hover`, `with reduced motion
the shop shows at once and its links still answer hover`.
- **Loops are bounded** (owner decision, 2026-11-02): entrances, scroll effects and hovers
  play, but once a page is still nothing keeps moving. An effect with the `loop` trigger
  plays the whole periods that fit in 5 s, at least one and at most three (a 600 ms wiggle
  three times, a 2.4 s twinkle twice, a 5 s float or a 14 s Ken Burns once, at its full
  length), then rests at its element's designed state; a loop with its own `stop` keeps it. The shader background's
  and the lens's clocks and the typing caret (four blinks) follow the same rule
  (`boundLoops`, `animation/bounded.ts`). This holds for every live player of a document: the
  HTML export of every kind, website and app Present and the slide show. A video or GIF is
  a recording of a set length and keeps playing its loops through it. On a website a loop
  starts when its element first comes into view, not at load. The data model is unchanged:
  `trigger: 'loop'` means "a few periods". Measured 2026-11-02: 1,966 of 10,775 templates
  (2,837 effects; websites 265 of 2,413, decks 653 of 2,819) have loops, most of them Ken
  Burns (1,007), falling sprites (350), float (330), twinkle (242) and wiggle (221).
  PowerPoint export writes no loop effects (Exports, below); clips keep their own loop.
- Exported HTML carries the same rule as CSS and runtime checks. A small "Pause motion"
  toggle (a 44 px tap target, keyboard reachable, remembered per site; WCAG 2.2.2) is written
  only where motion never ends (an endless animation, as a step with no bound: none in the
  exports of templates once loops are bounded). A single bounded pass, however long (a 14 s
  Ken Burns plays once and rests), gets no toggle (owner decision, 2026-11-02); reduced
  motion still stops it. While paused, an endless animation that starts later (a later
  slide's loop) waits too (2026-10-22 review; decks had no toggle before). Acceptance
  (`animation/bounded.test.ts`): `a loop plays the periods that fit in five seconds, one to
three`, `a loop with its own stop keeps it`, `the shader and the lens rest with their
loop`, `endless motion is found, a long single pass is not`; (`export/html/html.test.ts`):
  `a website whose loops are short has no pause toggle`, `a twelve-second loop plays once
with no pause toggle`. QA: `idle-motion` (docs/spec/quality.md, Website template QA scan)
  lists what moves without end, not a bounded pass still playing.
- No effect flashes more than three times in any second (WCAG 2.3.1): `flicker` patterns,
  blink and the livestream flash are generated within that bound, and a test checks every
  seed's luminance curve.

### 1.6 Static exports show the final state

PDF, PNG, JPEG, print, thumbnails, the gallery card, the Design panel previews and the
PPTX poster frame render each page at its final state: every entrance done, every exit
not played, loops at phase 0, the camera at rest (scale 1, offset 0), count-ups at their
value, hover and scroll states at rest. A page is designed in its final state; motion
only gets there. Acceptance: `a static export equals the page's final motion state`.

### 1.7 Determinism

Every effect is a pure function of time:

```ts
sample(effect: EffectId, ctx: EffectContext, t: number): MotionFrame
// ctx: the element's box, its params with defaults, its text segmentation, its seed,
// the page size, the element's depth; t: ms since the effect's own start
```

- **No clocks inside effects.** The player owns one clock; scroll and hover map to `t`
  (section 6); video export steps `t` frame by frame.
- **Seeded randomness only:** `seed = fnv1a(documentSeed + ':' + elementId + ':' + index)`;
  the document seed is the template id for templates and a random value stored in the
  document (`doc.motion.seed`) for user documents, so a document plays the same on every
  machine and in every export. The generator is mulberry32. Noise fields (ink, water,
  chalk, spray, boil) are value noise generated from the seed, never `Math.random`.
- **Loops are periodic:** `sample(t) = sample(t mod period)` with a seeded phase.
- **Generated masks and textures** (section 2.6) are computed once per element and size
  from the seed, cached, and thresholded per frame, so frame `n` never depends on frame
  `n − 1`.
- **The `random` transition** is the one exception the UI keeps for PowerPoint parity;
  in our own player it picks from the seed of the page and the show's start count, so an
  exported video is still reproducible.
- Acceptance: `every effect returns the same frame for the same time and seed`,
  `sampling frames out of order gives the same frames as in order`,
  `no effect reads the clock or Math.random`.

`MotionFrame` holds only what a renderer can draw: `opacity`, `translate`, `scale`,
`rotate`, `skew`, `origin`, `clip` (inset, circle, polygon, path), `mask` (a generated mask
id and threshold), `filter` (blur, grayscale, sepia, saturate, brightness, contrast,
hue-rotate), `stroke` (draw progress, dash, boil phase), `text` (per segment frames, or
replacement text for count-up, odometer, decode, flip-board), `overlays` (generated
pieces: tape, sparkles, dust, the route follower, typing dots) and `shake` (a camera
offset the page applies). Two renderers read it: the live DOM renderer (inline styles,
SVG masks; WAAPI keyframes sampled from `sample` for effects that only touch transform
and opacity) and the frame renderer the video export uses. Both use the same numbers.

**Before it starts**, an entrance's element is hidden (the player keeps its hidden class
until the step's start, the sampler reports it not visible), never shown at its first
frame: a clipped (`grid-slide`, wipes), moved (`popup-slam`, `window-drag`) or partial
first frame would sit on the page while the step waits for its delay (2026-10-22 review).
A part (an underline, a route's follower) still holds its first frame. The hidden class
sets `visibility: hidden`, not `opacity: 0` (2026-10-25): in Chromium an element whose
opacity goes from 0 to 1 stops being a stacking context and is laid out again, so a page
of text entrances started one after another (each its own timer) cost one layout per
element; visibility changes paint only, and a hidden element can no longer be focused or
clicked. Print shows it (`visibility: visible`). Acceptance: `the hidden state changes
visibility, not opacity` and `thirty elements with the new effects animate without layout`.

Built so far (9.6): `opacity` (a factor on the element's own), `x`/`y` (px) and `xp`/`yp`
(% of the box, page transitions), `scale`, `rotate`, and clips `inset` and `circle`; the
sampler adds `visible` and count-up `text`. The other fields arrive with the first effect
that needs them. Every effect, not only transform-and-opacity ones, plays as Web
Animations from the same compiled keyframes the sampler reads, so the live player seeks
too.

### 1.8 Performance budget

- Compositor-only properties (transform, opacity) wherever the look allows; `clip-path`
  and SVG masks next; `filter` last.
- At most 24 elements in motion at once on a page; at most 2 generated-mask effects and 3
  blurred elements at once (blur radius at most 16 px at 1080p); at most one canvas
  particle system a page (300 particles; confetti and fireworks 400 for 1.5 s).
- Generated masks render at half the element's size or less (soft edges hide it) and at
  most 1024 px on the long side.
- Loops pause when their page or section is off screen or the tab is hidden.
- A frame's script work stays under 8 ms on the reference laptop and under 16 ms with
  Chromium's 4× CPU throttle (a performance test plays the heaviest storyboard).
- The exported runtime: core sampler, easings and DOM renderer within 14 KB gzip (14,336
  bytes, measured as it ships: the joined sources minified by esbuild, as the app's build
  and the CLI's design page minify them, then gzipped; `animation/runtime-size.ts`); each
  effect module within 2 KB; an export serialises only the modules its pages use
  (like the player's `toString()` today, per effect), and the keyframes of only the page
  transitions its pages play, plus the fade reduced motion plays (`exportAnimationCss`; an
  app screen's arrivals bring their own, `arrivalCss`).
- No layout reads during animation except one scroll position per frame on websites.

### 1.9 Model

The current model stays valid; the additions are optional fields, so existing documents
and PowerPoint import are untouched.

- `ElementAnimation.effect` takes the ids of section 2 (a string union, as now).
- `ElementAnimation.params?: Record<string, number | string | boolean>`: the effect's
  parameters where they differ from its defaults (section 2 lists them).
- `ElementAnimation.easing?: EasingId` (section 1.4), else the effect's default.
- `ElementAnimation.split?: 'line' | 'word' | 'grapheme'` for text effects (graphemes
  through `Intl.Segmenter`; scripts that shape across letters, such as Arabic,
  Devanagari, Bengali, Thai, Khmer and Myanmar, split by word at the finest). Built with
  the text effects (9.9). `sync` is built (9.7).
- `ElementAnimation.trigger` gains `'loop'` (starts after the page's automatic sequence,
  repeats until the page leaves), `'hover'` (websites and apps), and `'scroll'` (scrubbed
  by scroll position, websites). `'auto'` on a website still means "when scrolled into
  view" (v1).
- `ElementAnimation.sync?: string`: the id of another element whose effect this one
  follows in time (a stat's count-up and its progress bar; a route's nodes).
- `ElementAnimation.at?: number`: ms on the page's clock at which an automatic step
  starts, instead of its place in the chain of delays (2026-11-14; docs/spec/video.md, 1,
  Absolute starts). Automatic steps only; it wins over `order`, `delay`, `sync` and a
  video element's time start; a step without `at` after one with it counts its delay from
  that step's start.
- `CanvasElement.depth?: number` from −1 (far) to 1 (near), 0 the page plane; inferred
  when absent (section 5.2).
- `Page.camera?: { move: CameraMove, amount?: number, duration?: number, direction? }`
  (section 5; built: `move: 'drift'`).
- `PageTransition.params?` and the new `TransitionEffect` ids of section 2.11 (`params`
  built with batch 3's app transitions, 9.12: `shared-axis` reads `axis`).
- `ElementLink.transition?: { effect, duration?, params? }` on a page link: the arrival
  an app screen plays when reached through that link (9.18).
- `ArtboardDocument.motion?: { seed?, family?, palette?, version?, policy? }`: the motion
  seed (1.7; absent: the template id, else the document id, `documentSeed`), what
  auto-animate chose (section 7.5) and how the document's players treat motion for their
  viewers (`policy`: `'never' | 'hover-only' | 'system' | 'always'`, absent `system`; 9.27). The
  Design panel's Motion item reads and writes it (docs/spec/stylepick.md, Design panel); restyling to a
  family re-runs the choreographer with the new family and keeps hand-set effects
  (`custom: ['animation']`).

The `.glad` parser drops a malformed motion field and keeps the rest of the document;
the template validator reports it. Schema 3 stays: every field is optional.

Acceptance: `documents without the new fields open, play and save unchanged`,
`a template with motion fields passes the validator and the new fields are typed`,
`the motion fields survive saving and reopening; malformed ones are dropped`,
`at most three loops a page and three parallax layers a section`.

---

## 2. Effect catalogue

Each effect is one file in `packages/artboard/src/animation/effects/<id>.ts` exporting its
keyframes (or `sample`), its defaults, its PowerPoint fallback, its reduced form and its
video notes (9.6). The engine lives in the artboard package, beside the model, the player
and the exports it drives: a package of its own would import the model's types and be
imported by it.

How to read the tables:

- **Batch:** B1 to B4 are the decided batches (TODO.md, the first to fourth batches); ★ marks a
  GladOffice invention added by this design, H the humour families (section 3.12);
  "kept" is an effect that exists today. Section 9 orders the build.
- **Kind:** entrance, emphasis, exit, loop, scroll, hover, transition, camera, burst.
- **Cost:** S compositor only (transform, opacity); M one clip-path, SVG mask, stroke or
  filter; L generated masks, many sub-pieces, canvas or blur.
- **PPTX:** what PowerPoint export writes. A name is an existing artboard effect and its
  current preset (`fade`, `fly-*`, `zoom`, `wipe`, `path`, `pulse`, `spin`, `grow`,
  `teeter`); "+preset" names a PowerPoint preset the engine does not write yet (an upstream
  engine edit, section 9.4); "static" means the element is written in its final state.
  Every lossy export is listed in the export notice, as typewriter and count-up are now.
- **Video:** notes for the frame renderer; "exact" means nothing special.

### 2.1 Kept effects, retuned

`fade`, `fly-left`, `fly-right`, `fly-up`, `fly-down`, `zoom`, `wipe`, `typewriter`,
`count-up`, the emphasis effects `pulse`, `spin`, `grow`, `teeter`, the exits and `path`
keep their ids, PowerPoint mapping and behaviour. Changes:

- They move from CSS keyframes to `sample`, with the same look, so they seek and export
  to video. `fly-*` keeps its 120/160 px distance only for PowerPoint parity; auto-animate
  uses `rise` instead (a fly of 120 px reads as PowerPoint 2007).
- `wipe` gains `from: 'left' | 'right' | 'top' | 'bottom'` (default left; PowerPoint
  wipe has the four directions); a vertical rail can then draw downwards instead of
  fading (v1's workaround). Built; PowerPoint always gets the side (left when `from` is not
  set: PowerPoint's own default is the bottom, so the side was lost before the 2026-10-22
  review). `wipe-out` takes `to` (default left) the same way, and PowerPoint import keeps
  the side: a wipe's direction becomes `from` (`wipeDown`: top; none: PowerPoint's
  default, the bottom), a wipe out's becomes `to`. `typewriter` is written as a wipe from
  the left.
- Both options name the side the wipe starts from, and the Animate panel labels them alike:
  From left, From right, From top, From bottom (PowerPoint's own wording). `to: left`
  covers the element starting at its left edge, like PowerPoint's Wipe exit From Left; the
  stored name `to`, the templates and the PowerPoint mapping stay as they are (owner
  decision, 2026-11-14: the labels said "To left", the opposite of what happens).
  Acceptance: `a wipe's direction labels name the side the edge starts from`.
- A wipe or wipe out on a group clips the group as one: a single edge crosses all its
  children, in the group's own box (the player, the video export, `render --time` and
  HyperFrames), and after a wipe out nothing of the group is drawn. With `to: left` the
  edge travels from the left side to the right, so the group's right end goes last (a
  mid-wipe frame shows that end alone, which is not a leftover). PowerPoint export flattens the group, so there each
  child is wiped by its own edge (listed as approximate; pptx-mapping.md). Acceptance:
  `after a wipe out to the left nothing of the group is drawn` (and the other sides),
  `a wipe out to the left clips the whole group by one edge`, `a wipe in from the left on a
  group clips the whole group by one edge`, `a group's exit leaves every child, those with
  effects of their own too`.
- `typewriter` types per grapheme with a caret (a 2 px bar in the text colour, blinking at
  1 Hz while typing, gone 400 ms after the end); PowerPoint still gets a wipe. Built as
  the parameter `caret` (default off, see below).
- `zoom` default scale from 0.6 to 0.85 (0.6 reads as a jump).
- Not applied yet as defaults: the typewriter caret and the zoom retune would change how
  existing templates look; the foundation keeps every kept effect exactly as it was (golden tests,
  9.6). `zoom` already takes `from` as a parameter, so auto-animate v2 can write 0.85.

### 2.2 Generic entrances

| Id · batch          | Kind     | Looks like                                                                                                               | Params (defaults)                                                                                                                                                  | Suits                                              | Browser · cost                     | PPTX                                               | Video                  |
| ------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ---------------------------------- | -------------------------------------------------- | ---------------------- |
| `rise` · B1         | entrance | Fades in while rising a short way; the calm default                                                                      | `distance` 24 px (2.2 % of page height at 1080p), `settle`, 560                                                                                                    | Body, labels, cards, icons; everything calm        | transform, opacity · S             | fade (+preset Float In)                            | exact                  |
| `scale-in` · B1     | entrance | Grows from 92 % with a spring, fading in                                                                                 | `from` 0.92, `spring-gentle`                                                                                                                                       | Cards, buttons, stickers, icons, small pictures    | transform · S                      | zoom                                               | exact                  |
| `grid-slide` · ★ B1 | entrance | Slides exactly one grid unit along one axis, no fade overshoot, hard stop; optional hairline grid shown for 600 ms first | `axis` x, `units` 1 (the page's column width, else 1/12 page), `reveal`, 700                                                                                       | Swiss and modernist layouts, tables, column text   | transform, clip to own box · S     | fly from the left (`axis` x) or the top (`axis` y) | exact                  |
| `blur-in` · B1      | entrance | From blurred and 4 % larger to sharp                                                                                     | `blur` 12 px, `from` 1.04, `settle`, 800                                                                                                                           | Pictures, quotes, hero titles on photos            | filter blur, transform · M         | fade                                               | blur costs ~3× a frame |
| `drop` · ★ B1       | entrance | Falls in from above with a spring and a short shadow, as a piece of paper or a card lands                                | `height` 60 px, `from` above (or `edge`: slides in from the nearest page edge, as an object placed on a table), `rotate` ±3° seeded, `spring-bouncy`, shadow grows | Cut-outs, stickers, cards, tier-list items         | transform, filter drop-shadow · M  | fly-down                                           | exact                  |
| `card-flip` · B2    | entrance | Turns in from edge on about its vertical axis (or `axis` x), as a card turned face up                                    | `axis` y, `from` 90°, `settle`, 700                                                                                                                                | Cards, tiles, team portraits, flash cards, reveals | 3-D transform with perspective · S | Grow & Turn (+preset Basic Swivel later)           | exact                  |

**Orders.** `grid-ripple` · B2 is an order, not an effect: the items of a collection or
grid get their effect's delays by their grid distance from an origin (`from` the reading
start, the centre or a corner; 80 ms a step), so a grid builds as a wave; rows and columns
are found from the items' centres (`animation/orders.ts`, `gridRipple`). Auto-animate and
templates write the delays it gives; PowerPoint plays them as they are. `card-flip` is used
with it for card grids ("the cards turn over one after another"). `radial-stagger` (9.13)
orders by straight distance from a seed point instead, and plays on a group by itself.

### 2.3 Text effects

All text effects keep the text selectable and readable at the end, run on the element's
own text (never a copy left behind), split by `split` (1.9) and respect right-to-left
order (the first word is the rightmost).

| Id · batch            | Kind            | Looks like                                                                                                                           | Params (defaults)                                                                                                 | Suits                                                    | Browser · cost                                                      | PPTX                                      | Video                             |
| --------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------- | --------------------------------- |
| `text-rise` · B1      | entrance        | Each line (or word) rises from behind an invisible baseline mask, as if pushed up from under the page                                | `split` line, from 115 % of the line's height (descenders hidden), stagger 90 (words 60), `reveal`, 800           | Titles, headings, quotes, eyebrows                       | per-line wrappers with `overflow: clip`, transform · S              | fly-up, by paragraph                      | exact                             |
| `text-blur` · B1      | entrance        | Words come into focus one after another                                                                                              | `split` word, `blur` 10 px, stagger 60, `settle`, 600                                                             | Subtitles, quotes, cinematic titles                      | per-word filter · M (blur budget: at most 12 words blurred at once) | fade                                      | blur cost                         |
| `text-pop` · B1       | entrance        | Words or graphemes pop up with a springy scale, each slightly later                                                                  | `split` word, `from` 0.6, `spring-bouncy`, stagger 50                                                             | Playful titles, kids, stories, posts                     | per-segment transform · S                                           | zoom                                      | exact                             |
| `typewriter` · kept   | entrance        | Types with a caret (2.1)                                                                                                             | `cps` 28 graphemes/s, caret on                                                                                    | Code, terminal, letters, notes, fake chats               | per-grapheme opacity · S                                            | wipe                                      | exact                             |
| `decode` · B1         | entrance        | Glyphs scramble through seeded characters and lock left to right                                                                     | `charset` the text's own script (Latin: A–Z0–9#%&; CJK: the text's own characters shuffled), lock stagger 30, 900 | Tech, cyber, HUD, neon, data titles                      | text replacement per frame · S                                      | wipe                                      | exact; text width locked to final |
| `flip-board` · B1     | entrance        | Split-flap characters flip through a few seeded values to the final one                                                              | `flips` 4–7 seeded per cell, 70 per flip                                                                          | Times, dates, prices, departures, countdowns             | per-cell two half-cards rotateX · M                                 | wipe                                      | exact                             |
| `odometer` · B1       | entrance        | Each digit column rolls vertically to its value; higher columns roll fewer turns                                                     | `turns` 2 on the units column, `settle`, 1400                                                                     | Stats, prices, counters, hit counters                    | per-digit column transform · S                                      | fade (notice)                             | exact                             |
| `count-up` · kept     | entrance        | The number counts from 0 (docs/spec/editors.md, Count up)                                                                            | as specified                                                                                                      | Stats                                                    | text replacement · S                                                | fade (notice)                             | exact                             |
| `highlighter` · B1    | emphasis        | A marker stroke sweeps behind the words, slightly skewed, with a rough seeded end                                                    | `role` accent, `opacity` 0.35, `skew` −2°, 600, after the text appears                                            | Key words in body, quotes, titles in handmade styles     | SVG path behind text (needs text layout boxes) · M                  | static (final highlight drawn as a shape) | exact                             |
| `underline-draw` · B1 | emphasis        | A line draws under the text from the start of the line; hand-drawn families boil it                                                  | `style` straight / hand / double / stitch / chalk, `width` 0.06 em, 500                                           | CTAs, key phrases, titles                                | SVG stroke dash · S                                                 | wipe (line drawn as a shape)              | exact                             |
| `track-in` · ★ B1     | entrance        | Letter-spacing closes from wide to the set value while fading in, as display type set by hand                                        | `from` +0.3 em, `settle`, 900                                                                                     | Art Deco, luxury, wordmarks, eyebrows in caps            | letter-spacing per frame (layout on one line only) · M              | fade                                      | exact                             |
| `brush-write` · ★ B2  | entrance        | The text is written along its reading direction by a brush-shaped mask with a dry-brush edge                                         | `edge` dry, `speed` 1 em per 60 ms, `ink`                                                                         | Calligraphy, hand-lettering, ink wash titles, signatures | generated mask (2.6, pattern `brush`) · L                           | wipe                                      | mask cache                        |
| `chalk-write` · B1    | entrance        | Written grapheme by grapheme with chalk grain, each grapheme wiped in along its width with a seeded wobble, dust puffs where it ends | `speed` 45 ms per grapheme, `dust` on                                                                             | Chalkboard titles and labels                             | generated mask (`chalk`), overlays for dust · L                     | wipe                                      | mask cache                        |
| `neon-on` · B1        | entrance        | Tubes flicker on (2–3 dips, seeded), then glow; optional hum loop after                                                              | `flicker` seed, glow `role` accent, 900; `hum` off                                                                | Neon signage, synthwave, night, livestream               | opacity + layered text-shadow/drop-shadow · M                       | fade                                      | glow is filter cost               |
| `wordart-bounce` · H  | entrance + loop | Each grapheme bounces in on a sine wave with a rainbow gradient fill, then keeps a slow wave and colour cycle for 5 s                | `wave` 0.2 em, `cycle` 4 s, stops at 5 s                                                                          | Kitsch-web titles, joke awards                           | per-grapheme transform, gradient on text · M                        | fade                                      | exact                             |
| `caption-slam` · H    | entrance        | Impact-style caption drops from 140 % scale to 100 % in 120 ms, the page shakes 4 frames                                             | `from` 1.4, `shake` 10 px, `on-twos`                                                                              | Meme captions, image macros, fake headlines              | transform; page `shake` · S                                         | zoom                                      | exact                             |
| `blink` · H           | loop            | On and off at 1 Hz, era-true; stops on after 5 s                                                                                     | `rate` 1 Hz, `stop` 5 s                                                                                           | Kitsch-web "NEW!", livestream "LIVE"                     | opacity steps · S                                                   | static                                    | exact                             |
| `danmaku` · H         | loop            | Short lines fly right to left across the page at seeded heights and speeds, as on-screen comments                                    | `lanes` 6, `speed` 180–260 px/s seeded, `density` 1 line/0.6 s, reads the element's paragraphs as the comments    | A `danmaku` comment list on livestream and meme pages    | per-line transform · S                                              | static (first comments placed)            | exact; loops for the page's time  |
| `chat-pop` · H        | entrance        | A chat bubble appears after a typing indicator (three dots pulsing for 500–900 ms seeded), pops with a spring                        | `typing` 700, `spring-snappy`, side left/right from geometry                                                      | Fake chats, messages, testimonials as chats              | overlay dots, transform · S                                         | zoom                                      | exact                             |

### 2.4 Picture effects

| Id · batch                   | Kind             | Looks like                                                                                                                   | Params (defaults)                                                                         | Suits                                               | Browser · cost                                          | PPTX                                                                | Video                                   |
| ---------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------- |
| `ken-burns` · B1             | loop (ambient)   | Slow push or pull with a small pan towards a focus point; seeded direction                                                   | `scale` 1.00 → 1.08, `pan` 3 % towards focus, period = page time (video) or 14 s, `glide` | Full-bleed and large photos, paintings, maps        | transform inside the picture's crop box · S             | +preset Grow/Shrink 108 % over the slide time (approx), else static | exact; the main ambient motion of video |
| `iris` · B1                  | entrance         | A circle opens from the subject's centre (or the picture's centre)                                                           | `origin` focus point, `reveal`, 1000                                                      | Portraits, shaped pictures, central compositions    | clip-path circle · S/M                                  | +preset Circle (shape), else zoom                                   | exact                                   |
| `diagonal-wipe` · B1         | entrance         | A straight edge sweeps diagonally across                                                                                     | `angle` 30°, `reveal`, 1000                                                               | Diagonal layouts, sport, energy                     | clip-path polygon · S/M                                 | wipe                                                                | exact                                   |
| `blinds` · B1                | entrance         | Slats open together or in sequence                                                                                           | `slats` 8, `axis` horizontal, `stagger` 40, 900                                           | Architecture, interiors, kitsch PowerPoint-2003     | clip-path per slat (one mask) · M                       | +preset Blinds, else wipe                                           | exact                                   |
| `torn-reveal` · B1           | entrance         | A torn paper edge (seeded jagged path with fibre fuzz) rips across, revealing the picture                                    | `from` left, `tooth` 14 px, `fibres` on, 1000                                             | Collage, scrapbook, zines, craft                    | clip-path path + white fibre overlay · M                | wipe                                                                | exact                                   |
| `focus-in` · B1              | entrance         | Rack focus: blur to sharp while the exposure settles                                                                         | `blur` 14 px, `brightness` 1.15 → 1, 900                                                  | Photos, quiet and cinematic families                | filter · M                                              | fade                                                                | blur cost                               |
| `colour-in` · B1             | entrance         | Grey (or sepia) to full colour, optionally in a wipe so colour floods in from one side                                       | `from` grayscale / sepia, `flood` none / left / centre, 1200                              | Archive photos, then-and-now, hand-tinted, heritage | filter (+ clip for flood) · M                           | fade                                                                | exact                                   |
| `polaroid` · B1              | entrance         | A white instant frame drops in, the image inside develops from milky grey-green to full colour over 1.6 s                    | `develop` 1600; the frame is the picture's own (9.9)                                      | Instant photos, scrapbook, stories, memories        | overlay frame, filter on the image · M                  | fade                                                                | exact                                   |
| `film-develop` · ★ B1        | entrance         | Darkroom print: the image rises out of white paper, shadows first, under a faint red safelight that fades out                | `curve` shadows → mids → highlights, 1800                                                 | Film, black and white, documentary photos           | SVG feComponentTransfer threshold over time · M         | fade                                                                | exact                                   |
| `spotlight` · ★ B1           | entrance         | Darkness; a soft light pool opens on the subject and widens to the full picture                                              | `origin` focus, `feather` 30 %, 1400                                                      | Low-key photos, still life, theatre, baroque        | radial mask · M                                         | +preset Circle, else fade                                           | exact                                   |
| `light-sweep` · ★ B1         | entrance         | Studio strobe: exposure settles from +1 stop as a soft specular band crosses the product                                     | `angle` 20°, band 18 % wide, 1100                                                         | Studio and product photos, cut-out products         | filter brightness + gradient overlay (blend screen) · M | fade                                                                | exact                                   |
| `scan` · ★ B2                | entrance         | A bright line scans top to bottom; the image appears behind it (thermal, X-ray, SEM, photocopier)                            | `axis` y, line `role` accent, 1200                                                        | Scientific photos, xerox, HUD, documents            | clip + gradient line · S/M                              | wipe (from top)                                                     | exact                                   |
| `depth-parallax` · B1 (2.5D) | camera on layers | Layers of a picture (its cut-out over its own ground, or overlapping cut-outs) move at different speeds with the page camera | depth per layer (5.2), `amount` 2 % of width                                              | Pictures with cut-outs, landscape illustrations     | transform per layer · S                                 | path per layer (5.4)                                                | exact                                   |
| `crash-zoom` · H             | camera           | A fast 3-step zoom onto a face or object, with motion blur, hold, release                                                    | `target` element or focus, `to` 2.2, `on-threes`, 450 + hold 800                          | Memes, reaction pictures, livestream                | page transform + blur · M                               | zoom (static at end)                                                | exact                                   |
| `deep-fry` · H               | loop             | Saturation and contrast pulse, JPEG-ish block jitter at 8 fps                                                                | `pulse` 2 Hz, `jitter` 2 px                                                               | Deep-fried memes                                    | filter + transform steps · M                            | static                                                              | exact                                   |

**Inside the frame** (owner decisions, 2026-11-02): a zoom or pan of a picture (`ken-burns`,
`hover-zoom`, `infinite-zoom`, `mesh-drift`, and `scroll-parallax` on a far picture) moves the
picture inside its own frame, which clips it; the picture's box never scales or moves, so it
never reaches past its section, covers its neighbours or shows its edges while the page
scrolls, and two such effects on one picture (an infinite zoom and a parallax on a hero) can
no longer undo each other's clip. The picture is `[data-motion-part="picture"]` inside the
frame's `[data-image-clip]` (`ImageBody`, the same on the canvas, in Present and in every
export); the effect's frames are that part's (`parts.picture`), with no clip of their own. An
infinite zoom's nested copies of a picture are parts in the same frame (`copy-1` … `copy-n`,
drawn by `ImageBody` at opacity 0 until the loop plays), not copies of the element beside it,
so they follow the frame at every width. A far picture's parallax pans the part by the
offset in % of its box, scaled about its centre by `1 + 2 × |offset| / height` so the frame
stays covered (`depth.ts` `panInFrame`); it adds to whatever else moves the part. On any other
element the effect scales or moves the element, clipped to its own box, as before (an infinite
zoom on a group of nested pictures keeps its `ghost` copies). The page camera's moves
(`drift`, `push-in`, `pull-out`, the `parallax-push` transition) and `crash-zoom` move the
page's layers, not a picture in its frame, and stay as they are (owner, 2026-11-02, for
`crash-zoom`). Acceptance (`animation/batch1b.test.ts`, `batch1.test.ts`,
`batch3-app.test.ts`, `motion.test.ts`, `review2.test.ts`, `export/html/flow.test.ts`):
`masks and pictures sample their look` (Ken Burns on the picture part, its box at rest),
`hover effects are at rest until hovered` (the picture part zooms, its box stays),
`infinite-zoom loops seamlessly through nested copies` (the picture and its copies are
parts, the box never scales), `on anything but a picture the element zooms, clipped to its box,
through ghost copies`, `mesh-drift is at rest at the start of each period and never shows an
edge`, `scroll parallax moves by depth over the section and pans far pictures inside their
frame`, `adds to the entrance instead of being replaced by it (or replacing it)`, `an infinite
zoom's copies are drawn inside the picture's frame, hidden until it plays`.

**A fading picture fades to its section's colour** (owner decision, 2026-11-02): in the web
export a picture that is a section's ground and fades with the scroll (`scroll-fade`, or any
scroll or scrub step that lowers its opacity) fades towards the colour designed behind it,
never to whatever the page shows in the other scheme: the section (its frame) takes that
colour as its background, unchanged in both schemes, as the picture is (`data-fade-ground`,
`export/html/semantic.ts`): the section's own plain ground under the picture, else the page's
designed background. Acceptance (`export/html/semantic.test.ts`): `a fading picture that is
a section's ground fades to the colour designed behind it`.

### 2.5 Lines, shapes and data

| Id · batch            | Kind                 | Looks like                                                                                                                                                                                                                            | Params (defaults)                                                                                                                                                                      | Suits                                                             | Browser · cost                                                             | PPTX                                                         | Video                        |
| --------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------- |
| `draw-on` · B1        | entrance             | The stroke draws along its path; a filled shape's outline draws, then its fill fades in                                                                                                                                               | `speed` constant along length or `duration` 1000, `fill` after 200, `plotter` (pen-up jumps between subpaths) off                                                                      | Lines, dividers, connectors, outlines, inlined SVG art, icons     | SVG `stroke-dashoffset`; lines and shapes are SVG already · S/M            | wipe (shape), else fade                                      | exact                        |
| `line-boil` · B1      | loop or modifier     | The outline wobbles at 8–12 fps between 3 seeded displacements, as hand-drawn animation boils                                                                                                                                         | `amount` 1.5 px, `fps` 10, `frames` 3 (one period is `frames` at `fps`, whatever the element's time)                                                                                   | Hand-drawn, doodles, crayon, marker, stick figures                | SVG feTurbulence seed swap + feDisplacementMap · M                         | static                                                       | exact                        |
| `route-draw` · B2     | entrance             | A route or rail draws from its start at constant speed; a **follower** (a dot, pin or the route's own icon) rides the head; nodes along it appear as the head passes them (`sync`)                                                    | `follower` dot / pin / element id, `speed` 600 px/s capped 2600 ms, `glide`, node pop `spring-gentle`                                                                                  | Timelines, roadmaps, maps, journeys, processes                    | stroke dash + `offset-path` for the follower · M                           | path (follower), wipe (rail)                                 | exact                        |
| `chart-grow` · B2     | entrance             | Bars rise from the baseline by category (stagger 60), lines draw left to right with points popping as the line passes, areas fill up, pies and rings sweep clockwise; titles, axes, gridlines and the legend are there from the start | `by` category, `stagger` 60, `reveal`, 1200                                                                                                                                            | Charts                                                            | per-category clips and pops in the chart SVG (`data-para-index` parts) · M | chart build by category (wipe; pies fade)                    | exact                        |
| `progress-fill` · B2  | entrance             | A bar fills along its length (from the left, or the bottom when tall); a ring or gauge fills clockwise from 12 o'clock                                                                                                                | `shape` auto / bar / ring (auto: a round shape is a ring, another shape a bar, a picture or group a ring when about square), `from` auto / left / right / top / bottom, `reveal`, 1200 | Progress bars, rings, gauges, funding goals                       | clip inset / polygon sweep · S                                             | wipe                                                         | exact                        |
| `bar-race` · B2       | entrance (video)     | A horizontal bar chart races through earlier periods to the chart as drawn: each period the bars grow or shrink to that period's values and reorder by rank                                                                           | `periods` the earlier values (`;` between periods, `,` between categories, in category order), `period` 1200 per step                                                                  | Video and story charts with time series                           | per-category scale and move in the chart SVG · M                           | static (final chart)                                         | exact; video only by default |
| `shape-morph` · B2    | entrance or emphasis | The outline morphs from another shape (`from`) into the element's own; both are resampled to 96 points along their first subpath, the start aligned                                                                                   | `from` shape id or path (0–100 box), `glide`, 900                                                                                                                                      | Logos, icons, blobs, morphing accents                             | path `d` interpolation per frame · M (WebKit: shows the end)               | static (Morph between slides when the pair spans two slides) | exact                        |
| `contour-rise` · ★ B2 | entrance             | Contour lines appear level by level from the lowest, each drawing on                                                                                                                                                                  | `by` level (stroke order or nesting), stagger 120                                                                                                                                      | Contour maps, topography, op-art rings                            | stroke dash per path · M                                                   | fade                                                         | exact                        |
| `annotate` · H        | entrance             | A red circle or arrow is drawn in one quick hand stroke around or at the target, overshooting its start, with a little boil                                                                                                           | `shape` circle / arrow / underline / cross, `target` element, `stroke` 6 px, 450, `on-twos`                                                                                            | Screenshot annotation memes, "this one" callouts, joke flowcharts | SVG stroke dash · S                                                        | wipe (shape)                                                 | exact                        |

### 2.6 Material reveals (one mask engine, many media)

The core of the style signatures. One generator family makes a greyscale mask for an
element from its seed and size; the effect thresholds it over time (`mask >= 1 − p`) with a
soft edge. Each pattern imitates how a medium puts colour on a surface. Masks are SVG
(`<mask>` with a generated image or pattern) in the live renderer and canvas images in the
frame renderer; both come from the same generator.

| Id · batch                | Pattern (how the mask is built)                                                                                                                                       | Looks like                                                                                                                  | Params (defaults)                                           | Suits (families, section 3)                            | Cost | PPTX                            |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------ | ---- | ------------------------------- |
| `ink-roll` · ★ B1         | A brayer pass: a ragged leading edge across the element; behind it, ink coverage thresholds a speckle noise from 40 % to 100 % (a second pass fills the gaps)         | A linocut or woodcut being inked and pressed: speckled first, then solid                                                    | `from` left, `passes` 2, `scene` or `reveal`                | relief-print, newsprint                                | L    | wipe                            |
| `brush-reveal` · ★ B1     | 2–4 broad seeded brush strokes along the element's long axis, each a band with dry-brush gaps at its tail                                                             | Opaque paint laid in a few confident strokes                                                                                | `strokes` 3, `edge` matte / impasto / dry, 1200             | gouache, oil-paint, folk-painting, signage             | L    | wipe                            |
| `hatch-in` · ★ B1         | Seeded hatching lines at 45° accumulate, then a cross-hatch at −45°, then full tone                                                                                   | A pencil or etching needle building tone                                                                                    | `angle` 45°, `layers` 2, `line` 3 px, 1400                  | pencil, intaglio, technical                            | L    | wipe                            |
| `scribble-in` · ★ B1      | A seeded zigzag scribble path sweeps the area, thick waxy stroke                                                                                                      | Crayon or oil pastel colouring in, a bit outside the lines                                                                  | `density` 1.2, 1200                                         | pastel-crayon, doodle-cartoon, chalk                   | L    | wipe                            |
| `dab-in` · ★ B2           | Short seeded dabs (or dots) placed in random order until covered                                                                                                      | Impressionist dabs, pointillist dots                                                                                        | `shape` dab / dot, `size` 2.5 %, 1400                       | impressionist, folk-painting (dots: aboriginal, Warli) | L    | dissolve-like fade              |
| `spray-in` · ★ B2         | A soft spray cone travels; speckle noise thresholded around its path                                                                                                  | Spray paint or airbrush; with `stencil` the edge is hard                                                                    | `stencil` off, 1000                                         | street-spray, neo-brutal, synthwave airbrush           | L    | wipe                            |
| `ink-bleed` · B1          | Domain-warped noise distance field from one or more seeded origins, thresholded with `ink` easing; a darker rim at the wet edge                                       | Watercolour blooming on wet paper (`medium: water`), ink spreading in rice paper (`ink`), dye wicking through cloth (`dye`) | `medium` water, `origins` 1–3, 1600                         | watercolour, ink-wash, dye-cloth                       | L    | fade                            |
| `halftone-develop` · ★ B1 | A halftone screen (dots at the element's tone) whose dot radius grows with time; at the end the screen melts to continuous tone (or stays, `keep`)                    | The picture appears dot by dot, as newsprint, Ben-Day dots or a riso screen                                                 | `cell` 10 px, `angle` 45°, `keep` off, 1400                 | newsprint, screen-print, pop-maximal, comics           | M    | fade                            |
| `stitch` · ★ B1           | A grid of cells (`cross`) or a stitch path along outlines (`running`, `satin`); cells revealed by colour region then in serpentine rows, each cell first `/` then `X` | Cross-stitch or embroidery being stitched                                                                                   | `kind` cross / running / satin, `cell` 2.5 % of width, 1800 | stitch-textile                                         | L    | wipe                            |
| `weave` · ★ B2            | Vertical warp strips appear, then horizontal weft strips pass over and under in alternate rows                                                                        | The picture is woven in                                                                                                     | `warp` 24, `weft` 24, 1600                                  | weave-knit                                             | L    | +preset Checkerboard, else wipe |
| `pixel-resolve` · B2      | Pixelation from 32 px blocks halving each step to 1 px, `steps(6)`                                                                                                    | A low-resolution image resolves                                                                                             | `from` 32, `steps` 6, 900                                   | pixel-retro, kitsch-web, generative                    | M    | +preset Dissolve In, else fade  |
| `paint-fill` · ★ B2       | Line art first (the element's dark pixels or outline stroke via threshold), then colour fills region by region (connected regions of the picture, ordered by size)    | Ligne claire comics, colouring book, cloisonné, stained glass leading then glass                                            | `line` threshold 0.35, 1600                                 | comics, tile-mosaic (glass), picture-book              | L    | fade                            |
| `carve` · ★ B3            | A raking light angle moves from flat to 35°, deepening an emboss computed from the picture's luminance                                                                | Relief carving, embossing, pressed metal, blind emboss                                                                      | `angle` 35°, 1400                                           | wood-metal-craft, ephemera                             | L    | fade                            |
| `drip` · ★ B3             | A top edge flows down with seeded drips running ahead                                                                                                                 | Glaze pouring, paint dripping                                                                                               | `drips` 8, 1400                                             | ceramic glaze (tile-mosaic), expressive, horror        | L    | wipe (from top)                 |

Masks degrade gracefully: if a pattern cannot run (no SVG mask support, budget exceeded)
the effect falls back to `wipe` in its direction with the same timing. Acceptance:
`each material pattern reaches full coverage exactly at the end`, `material masks are
identical for the same seed and size`, `a material reveal over budget falls back to a
wipe`.

### 2.7 Assembly and handmade effects

| Id · batch               | Kind     | Looks like                                                                                                                                                                                             | Params (defaults)                                                     | Suits                                                                   | Browser · cost                                                              | PPTX                                              | Video                                                   |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| `stop-motion` · B1       | modifier | Any entrance played `on-twos` with ±1.5° seeded rotation and ±1 px position jitter per held frame (stylepick's "stop-motion" personality)                                                              | `fps` 12, `jitter` 1.5°                                               | Collage, cut-out, clay, toys, paper                                     | applies to the effect's frame · S                                           | as the base effect                                | exact                                                   |
| `stamp` · B1             | entrance | Comes down from 130 % with a slight turn, lands hard at 120 ms, ink spreads a little (edge texture), optional page shake of 2 px                                                                       | `rotate` −8° → seeded ±4°, `ink` on, `shake` off                      | Stamps, seals, dates, badges, "approved", logos                         | transform + mask texture · M                                                | zoom                                              | exact                                                   |
| `tape` · B1              | entrance | The element drops in (stop-motion), then one or two strips of translucent tape slap onto its corners                                                                                                   | `pieces` 1–2 seeded corners, tape colour from palette at 60 % alpha   | Photos and notes in collage, scrapbook, moodboards                      | overlays (generated SVG tape with torn ends) · S                            | fade (tape omitted)                               | exact                                                   |
| `cutout-drop` · ★ B1     | entrance | A paper cut-out drops onto the page with a flutter (two small rotations) and a shadow that tightens on landing                                                                                         | `flutter` 2, `on-twos`                                                | Cut-outs, stickers, collage pieces                                      | transform + drop-shadow · M                                                 | fly-down                                          | exact                                                   |
| `fold-up` · ★ B1         | entrance | Lies flat (rotateX 80° from its bottom edge) and stands up like a pop-up book layer, shadow growing behind it                                                                                          | `hinge` bottom, `perspective` 1200, `spring-gentle`                   | Paper layers, pop-up, kirigami, dioramas                                | 3D transform · S                                                            | +preset Basic Swivel, else fly-up                 | exact                                                   |
| `layer-stack` · ★ B1     | entrance | Paper layers slide in from depth back to front, each casting a growing soft shadow onto the one below                                                                                                  | `order` by depth, stagger 140, `settle`                               | Paper layers, cut paper landscapes                                      | transform, drop-shadow · M                                                  | fade by layer                                     | exact                                                   |
| `cut-unfold` · ★ B2      | entrance | A folded paper cut opens along its symmetry axis: half, then the mirror half swings out (rotateY 180° → 0)                                                                                             | `axis` vertical, 1000                                                 | Papel picado, jianzhi, wycinanki, scherenschnitt, symmetrical ornaments | two clipped copies, 3D transform · M                                        | +preset Split, else wipe                          | exact                                                   |
| `fold-unfold` · ★ B2     | entrance | Unfolds along creases (2–3 panels) like a letter or origami                                                                                                                                            | `panels` 3, `axis` y                                                  | Origami, letters, invitations, cardboard                                | clipped copies, 3D transforms · M                                           | fade                                              | exact                                                   |
| `scroll-unroll` · ★ B2   | entrance | A hand scroll unrolls horizontally (a hanging scroll vertically): a rod shadow travels, the paper behind it appears                                                                                    | `axis` x (hanging: y), 1600                                           | Ink wash, East Asian painting, certificates, maps                       | clip + rod overlay · M                                                      | wipe                                              | exact                                                   |
| `pull-print` · ★ B2      | entrance | A sheet is laid on the block and pulled off: the element appears reversed for a moment under paper, then the paper peels away                                                                          | 1400                                                                  | Etching, letterpress, monotype                                          | overlay paper, 3D transform · M                                             | wipe                                              | exact                                                   |
| `plate-register` · ★ B1  | entrance | The element's colour plates arrive misregistered (each offset 12–24 px in seeded directions, multiplied), then slide into register; a last 1 px drift is kept for 200 ms                               | `plates` 2–3 (palette colours), 1100                                  | Risograph, screen print, gig posters, two-colour designs                | per-plate copies with colour-matrix filters, `mix-blend-mode: multiply` · L | fade                                              | exact                                                   |
| `key-block` · ★ B2       | entrance | The black key block prints first (line only), then each colour block registers on top in turn, with a bokashi gradient wipe on skies                                                                   | `blocks` 3, 1800                                                      | Ukiyo-e, shin-hanga, chiaroscuro woodcut, nianhua                       | as plate-register + threshold · L                                           | fade                                              | exact                                                   |
| `tile-flip` · ★ B2       | entrance | The picture is split into tiles that flip in (rotateY) in a diagonal, spiral or pattern order                                                                                                          | `tiles` 8×8, `order` diagonal, 1400                                   | Mosaic, zellige, azulejo, terrazzo, kintsugi (gold seams draw last)     | clipped tile copies (≤ 144) · L                                             | +preset Checkerboard, else dissolve-fade          | exact                                                   |
| `lead-light` · ★ B2      | entrance | Stained glass: the leading draws on, then each pane lights from behind, by region                                                                                                                      | 1600                                                                  | Stained glass, cloisonné, Art Nouveau windows                           | `paint-fill` + glow · L                                                     | fade                                              | exact                                                   |
| `pattern-grow` · ★ B2    | entrance | A pattern is constructed from its centre by symmetry: the motif, then its rotations, ring by ring                                                                                                      | `fold` 8 (rotational order guessed from the shapes), ring stagger 120 | Islamic geometric, kolam, mandalas, rosettes, Celtic knots              | grouped shapes by distance and angle · M                                    | fade by ring                                      | exact                                                   |
| `fan-reveal` · ★ B1      | entrance | Rays and fans open from a symmetry axis in mirrored pairs, centre first                                                                                                                                | `axis` vertical, pair stagger 70, origin bottom                       | Art Deco, sunbursts, Art Deco frames, fans                              | per-shape transform from its base · S                                       | zoom by pair                                      | exact                                                   |
| `blueprint-build` · ★ B1 | entrance | Grid appears, construction lines extend past their ends, dimensions tick in, then the drawing fills                                                                                                    | grid 600, lines `draw-on` 900 (overshoot 6 %), fill 400               | Blueprints, technical drawings, architecture, patents                   | stroke dash, overlays for construction lines · M                            | wipe                                              | exact                                                   |
| `iso-build` · ★ B2       | entrance | Isometric blocks rise from the ground plane back to front, settling with a small bounce                                                                                                                | `rise` 40 px, `order` by depth, `spring-gentle`                       | Isometric, voxel, low-poly, toy bricks                                  | transform per part (inlined SVG) · M                                        | fly-up                                            | exact                                                   |
| `squash-pop` · ★ B1      | entrance | Pops up with squash and stretch (1.4) and lands on twos                                                                                                                                                | `spring-bouncy`, `k` 0.08, `on-twos` for clay                         | Clay, toys, cartoons, kawaii, stickers                                  | transform · S                                                               | zoom                                              | exact                                                   |
| `parts-reveal` · ★ B1    | entrance | An inlined SVG picture's parts appear back to front in document order (`scale-in` 300, stagger 40, at most 1.2 s); repeated small parts (paw prints, dots, stars) appear as `stamp`s along their order | `as` scale-in / stamp, stagger 40                                     | Flat vector art, icons, trails, isotype                                 | the SVG inlined in the show and export, per-part transform · M              | fade                                              | exact                                                   |
| `smear-in` · ★ B2        | entrance | Flies in within 200 ms with a motion-blur smear and a one-frame overshoot, as an anime smear frame                                                                                                     | `from` side, 200 + settle 160                                         | Anime, games, sport                                                     | transform + directional blur · M                                            | fly                                               | exact                                                   |
| `build-up` · ★ B3        | entrance | Courses rise bottom-up like masonry being laid: elements in horizontal bands, lowest band first                                                                                                        | band stagger 120                                                      | Architecture, brutalist, stacks, columns of cards                       | per-element transform · S                                                   | fly-up                                            | exact                                                   |
| `block-slam` · ★ B1      | entrance | Geometric blocks slide on their axis or a 15° diagonal and stop dead; headline lands last                                                                                                              | `reveal`, 600, no overshoot                                           | Bauhaus, constructivism, De Stijl, colour blocks                        | transform · S                                                               | fly from its side (`from`, else its nearest edge) | exact                                                   |
| `stomp` · ★ B2           | entrance | Lands with a hard offset shadow that shrinks from 12 to 4 px in three steps; page jolts 3 px                                                                                                           | `steps(3)`                                                            | Neo-brutalism, punk, rave flyers                                        | transform, box-shadow steps · S                                             | zoom                                              | exact                                                   |
| `glass-focus` · ★ B1     | entrance | A glass panel rises while its backdrop blur grows from 0 to its value; what is behind it defocuses                                                                                                     | `blur` to the panel's own, 700                                        | Glassmorphism, frosted UI, Frutiger Aero                                | backdrop-filter (fallback: tinted panel fade) · M/L                         | fade                                              | backdrop blur is rendered by blurring the layers behind |
| `backlight` · ★ B2       | entrance | A screen behind the scene lights up warm; silhouettes slide in with a pendulum swing of their parts                                                                                                    | light 800, slide 700                                                  | Shadow puppets, wayang, silhouettes, theatre                            | gradient overlay, transforms · M                                            | fade                                              | exact                                                   |
| `glitch-in` · ★ B2       | entrance | RGB-split slices jump for 300 ms, then lock                                                                                                                                                            | `slices` 6, seeded                                                    | Glitch, cyber, synthwave, error pages                                   | clipped copies with offsets · M                                             | fade                                              | exact                                                   |
| `crt-on` · ★ B2          | entrance | A bright horizontal line expands to the full screen, phosphor glow fades, scanlines stay faint                                                                                                         | 700, `scanlines` 8 %                                                  | Pixel, retro computing, terminal, retro TV                              | transform scaleY, overlay · S                                               | +preset Split, else zoom                          | exact                                                   |
| `popup-slam` · H         | entrance | A dialog appears in 3 frames (30 % → 108 % → 100 %) and shakes left-right twice                                                                                                                        | `on-threes`, `shake` 6 px                                             | Kitsch-web dialogs, fake error dialogs, pop-up ad parodies              | transform steps · S                                                         | zoom                                              | exact                                                   |
| `window-drag` · H        | entrance | A window is dragged into place in choppy 8 fps steps along a slightly wobbly path, leaving 2–3 fading "trail" copies                                                                                   | trail on, 900                                                         | 90s desktop windows, fake app screens                                   | transform steps + ghost copies · M                                          | path                                              | exact                                                   |
| `tier-drop` · H          | entrance | An item card drops from above the page into its row, squashes, settles; worst row items wobble                                                                                                         | `spring-bouncy`, `on-twos`                                            | Tier lists, starter packs, rankings, bingo                              | transform · S                                                               | fly-down                                          | exact                                                   |

### 2.8 Emphasis

| Id · batch                      | Looks like                                                     | Params (defaults)           | Suits                                    | Cost | PPTX   |
| ------------------------------- | -------------------------------------------------------------- | --------------------------- | ---------------------------------------- | ---- | ------ |
| `pulse` · kept                  | Grows 10 % and back                                            |                             | CTAs, a key figure                       | S    | pulse  |
| `spin`, `grow`, `teeter` · kept | as now                                                         |                             |                                          | S    | same   |
| `wiggle` · B2                   | Two quick seeded rotations ±3°                                 |                             | Stickers, playful CTAs, flags            | S    | teeter |
| `sheen` · ★ B1                  | A specular band sweeps across once (gold, foil, glass, chrome) | `angle` 25°, band 14 %, 900 | Gold text, foil, luxury, Art Deco, glass | M    | static |
| `shake` · H                     | The element (or with `page`, the camera) jolts 4 frames        | `amount` 8 px, `on-twos`    | Error dialogs, captions, impacts         | S    | teeter |
| `glow-up` · H                   | Brightness and outer glow step up once (galaxy-brain levels)   | `level` 1–4, 500            | Galaxy brain panels, achievements        | M    | pulse  |

### 2.9 Loops

Loops start after the page's automatic sequence, are periodic (1.7), pause off screen, are
off under reduced motion and count toward the three-per-page limit. A loop plays a few
periods and rests (1.5, Loops are bounded); "continuous" below describes one period.

| Id · batch           | Looks like                                                                                                                                                                                                                    | Params (defaults)                                                                                                              | Suits                                                 | Cost       | PPTX                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ---------- | -------------------------------- |
| `float` · B1         | Drifts up and down on a sine, seeded phase                                                                                                                                                                                    | ±6 px, period 5 s                                                                                                              | Stickers, balloons, icons, cut-outs, clouds           | S          | path (one cycle, repeat)         |
| `rotate-loop` · B1   | Slow continuous turn; with `steps` it ticks                                                                                                                                                                                   | 20 s per turn (the 1.3 ambient scale's longest; it was 24 s, over a template's 20 s, until the 2026-10-22 review); `steps` off | Badges, seals, suns, gears, "under construction"      | S          | spin (repeat until end of slide) |
| `heartbeat` · B1     | Double pulse, rest                                                                                                                                                                                                            | 1.2 s period                                                                                                                   | Hearts, "live" dots, love and health                  | S          | pulse (repeat)                   |
| `line-boil` · B1     | (2.5)                                                                                                                                                                                                                         |                                                                                                                                |                                                       | M          | static                           |
| `fall-loop` · B2     | Seeded sprites fall across the element's box, sway and rotate: `snow`, `petals`, `leaves`, `bubbles` (rise), `confetti` (slow), `stars` (twinkle in place); each sprite falls once or twice a period, so the loop is seamless | `kind` snow, `count` 40, `colors`, period 8 s                                                                                  | Seasons, festivals, underwater, weddings, night skies | L (pieces) | static (none)                    |
| `twinkle` · B2       | The element dims and shrinks briefly, then shines; each element on its own seeded phase                                                                                                                                       | period 2.4 s, `amount` 0.4                                                                                                     | Celestial, festive, glitter                           | S          | static                           |
| `breeze` · ★ B2      | Sways from its attachment point (`pivot` top: hanging flags, tassels; bottom: plants), seeded phase                                                                                                                           | ±2.5° (`angle`), period 4 s                                                                                                    | Botanical, cosy, papel picado, flags                  | S          | teeter (once)                    |
| `gate-weave` · ★ B2  | The film frame weaves 0.5 px, grain flickers, occasional dust                                                                                                                                                                 | 24 fps holds                                                                                                                   | Film, cinematic, vintage                              | M          | static                           |
| `neon-hum` · ★ B2    | Very small glow breathing with one seeded flicker every 6–10 s                                                                                                                                                                | ±6 % glow                                                                                                                      | Neon, signage                                         | M          | static                           |
| `grid-scroll` · ★ B2 | A perspective floor grid scrolls towards the viewer                                                                                                                                                                           | period 2 s                                                                                                                     | Synthwave, retro-futurism                             | S          | static                           |
| `mesh-drift` · ★ B3  | The gradient's stops drift slowly                                                                                                                                                                                             | period 18 s                                                                                                                    | Gradient mesh, aurora, Frutiger Aero                  | M          | static                           |
| `marquee` · B3       | Text or a row of items scrolls continuously and seamlessly                                                                                                                                                                    | 60 px/s, pauses on hover and focus                                                                                             | Websites, kitsch-web, livestream tickers              | S          | static                           |
| `rainbow-cycle` · H  | Hue rotates through the spectrum                                                                                                                                                                                              | 4 s, stops at 5 s on text                                                                                                      | WordArt, kitsch                                       | M          | static                           |
| `glitter` · H        | Seeded sparkle sprites twinkle over the element's area                                                                                                                                                                        | 12 sparkles                                                                                                                    | Glitter homepages, glam, livestream gold              | S          | static                           |
| `stuck-progress` · H | A progress bar fills in choppy jumps to 99 %, holds, then jumps to 100 % (or stays stuck)                                                                                                                                     | hold 1.6 s, `stuck` off                                                                                                        | Fake progress bars, loading jokes                     | S          | wipe                             |
| `hourglass` · H      | Flips 180° every 2 s with sand sprite falling                                                                                                                                                                                 |                                                                                                                                | Waiting jokes, 90s desktop                            | S          | spin                             |

### 2.10 Bursts

| Id · batch         | Looks like                                                                                                                                                                                      | Params (defaults)                                    | Suits                                     | Cost       | PPTX   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------- | ---------- | ------ |
| `confetti` · B2    | One burst of seeded paper pieces from the element (one origin, or two from its lower corners with `origins` 2), falling with drag and flutter, gone by 2.4 s; the element itself stays as it is | `count` 60 (64 at most), `origins` 1, `colors`, 2400 | Birthdays, awards, launches, celebrations | L (pieces) | static |
| `fireworks` · H    | 2–4 seeded shells rise, burst into gold and red sparks, fall                                                                                                                                    | 3 shells, 1.8 s                                      | Livestream style, New Year, festivals     | L (canvas) | static |
| `cursor-trail` · H | Stars follow the pointer and fade (websites only, pointer: fine)                                                                                                                                | 12 sprites, 600 ms life                              | Kitsch-web                                | S          | none   |

### 2.11 Page transitions

Kept: `fade`, `push`, `zoom`, `wipe`, `split`, `circle`, `cover`, `uncover`, `dissolve`,
`random`, `morph` (as now), with new parameters: `fade` `through: black | white` and
`flicker` (a neon power cut), `circle` `fill: <colour role>` (a solid circle covers, then
opens on the next page) and `rotate` (a kaleidoscope turn), `wipe` `angle` (diagonal
wipes), `push` `fade` (Material's shared axis). Built (2026-10-22 review): `fade`
`through: black` (black for the first half, then the page fades in) and `from: left |
right | top | bottom` on `wipe` (own side left), `push`, `cover` and `uncover` (right),
played as forms (`fade-black`, `wipe-from-top`, …) by the show, the HTML export and the
video export's frames, and written to PowerPoint as `thruBlk="1"` and `dir` (the way the
move goes, away from `from`: left → `r`, right → `l`, top → `d`, bottom → `u`), which
import reads back; the Animate panel sets them (9.18).
New:

| Id · batch            | Looks like                                                                                                              | Default ms | Suits                                       | Browser · cost                         | PPTX                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------- | -------------------------------------- | ----------------------------------------------------- |
| `parallax-push` · B1  | A push in which the pages' layers travel at speeds by depth: far 0.6×, page plane 1×, near 1.25×                        | 1000       | Photos, cut-outs, landscapes, travel        | per-layer transforms of both pages · M | push                                                  |
| `zoom-through` · B2   | Zooms into an element of the old page (a picture, a window, a circle) until it fills the screen; the new page is inside | 1100       | Continuity (5.3), maps, products            | transform + clip · M                   | +transition Fly Through (`p14:flythrough`), else zoom |
| `page-curl` · B2      | A page curl with paper shading                                                                                          | 1000       | Books, notebooks, scrapbooks, picture books | clip + gradient on a curl · L          | +transition Page Curl (`p15:prstTrans`), else wipe    |
| `curtains` · B2       | Theatre curtains close and open                                                                                         | 1600       | Theatre, gala, puppet stage                 | overlays · M                           | +transition Curtains (`p15:prstTrans`), else split    |
| `ripple` · B2         | A ring wave from a point                                                                                                | 1200       | Water, calm, wellness                       | displacement filter · L                | +transition Ripple (`p14:ripple`), else circle        |
| `gallery` · B2        | Pages slide like frames on a wall with a reflection floor                                                               | 1200       | Portfolios, galleries                       | 3D transforms · M                      | +transition Gallery (`p14:gallery`), else push        |
| `conveyor` · B2       | Pages ride a conveyor with perspective                                                                                  | 1200       | Products, process, factories                | 3D transforms · M                      | +transition Conveyor (`p14:conveyor`), else push      |
| `cube` · B2           | The page turns as a cube face                                                                                           | 1000       | Tech, product, showy apps                   | 3D transforms · M                      | +transition Cube (`p14:prism`), else push             |
| `ink-wipe` · B2       | An ink blot spreads (2.6 `ink-bleed`) to fill the screen with the next page                                             | 1200       | Ink wash, watercolour, calligraphy          | generated mask · L                     | fade                                                  |
| `torn-paper` · B2     | The old page is torn away along a jagged seeded line                                                                    | 1000       | Collage, zines, scrapbooks                  | two clipped halves + fibre edge · M    | split                                                 |
| `brush-wipe` · ★ B1   | A broad brush stroke paints the next page across                                                                        | 900        | Gouache, oil, folk, signage                 | generated mask · L                     | wipe                                                  |
| `plate-slide` · ★ B1  | The next page's plates slide in misregistered and lock (2.7 `plate-register`)                                           | 900        | Risograph, screen print                     | per-plate copies · L                   | push                                                  |
| `eraser-wipe` · ★ B1  | A felt eraser sweeps across, leaving a chalk smudge that clears to the next page                                        | 800        | Chalkboard, classroom, whiteboard           | mask + smudge overlay · M              | wipe                                                  |
| `press` · ★ B2        | The old page lifts off like a print pulled from the block (stiff paper, slight tack for 120 ms)                         | 1000       | Relief and intaglio prints                  | 3D transform, paper shading · M        | +transition Peel Off (`p15:prstTrans`), else wipe     |
| `pop-up-page` · ★ B2  | The old page's layers fold flat away from the reader, the next page's layers stand up (2.7 `fold-up`)                   | 1200       | Paper layers, pop-up books                  | 3D transforms per layer · M            | +transition Origami (`p15:prstTrans`), else fade      |
| `seam` · ★ B2         | A running stitch draws across; the page is pulled off along it                                                          | 1000       | Stitch and textile families                 | stroke + clip · M                      | split                                                 |
| `shutter` · ★ B2      | A camera aperture closes and opens with blades                                                                          | 700        | Photo families                              | clip polygons · S/M                    | circle                                                |
| `film-burn` · ★ B3    | A warm light leak blooms over the cut                                                                                   | 900        | Film, cinematic, memories                   | gradient overlay, blend screen · M     | fade                                                  |
| `pixel-dissolve` · B2 | Blocks dissolve in seeded order                                                                                         | 700        | Pixel, retro computing, kitsch              | block mask · M                         | dissolve                                              |
| `scroll-roll` · ★ B2  | The old page rolls up onto a rod, the next is under it                                                                  | 1200       | Ink wash, East Asian painting               | clip + rod overlay · M                 | wipe                                                  |
| `grid-push` · ★ B1    | Columns of the old page leave one after another, the new page's columns arrive, 60 ms apart                             | 800        | Swiss, editorial grids                      | per-column clip copies · M             | push                                                  |
| `checkerboard` · H    | PowerPoint 2003 checkerboard                                                                                            | 900        | Kitsch-web, joke decks                      | block mask · M                         | +transition Checker (`p:checker`)                     |
| `newsflash` · H       | The new page spins in from the centre, two turns, as 2003's "Newsflash"                                                 | 1000       | Kitsch-web, joke headlines                  | transform · S                          | +transition Newsflash (`p:newsflash`)                 |
| `blinds-tr` · H       | PowerPoint blinds                                                                                                       | 800        | Kitsch-web                                  | block mask · M                         | +transition Blinds (`p:blinds`)                       |
| `whip-pan` · ★ B2     | A fast pan with motion blur                                                                                             | 450        | Cinematic, sport, video reels               | transform + blur · M                   | push                                                  |

The PowerPoint transition elements named here are those the PresentationML schema defines
(`p:checker`, `p:blinds`, `p:newsflash`; PowerPoint 2010's `p14:*`; PowerPoint 2013's
`p15:prstTrans prst="…"`); the engine writes them inside `mc:AlternateContent` with a
fade fallback, as it writes morph. Each needs an engine test against PowerPoint before it
ships (9.4).

**How the batch-2 transitions play (built 2026-10-22, 9.10).** As the kept ones: keyframes on the
new page over the show's background (the old page is not kept in the show; the video
renderer draws it under the new one). The 3-D ones (`gallery`, `conveyor`, `cube`,
`pop-up-page`) turn the new page in perspective, `cube` and `pop-up-page` about an edge;
`zoom-through` opens the new page from a small circle in the centre while it grows;
`page-curl` uncovers it behind a diagonal fold from the bottom-right corner; `curtains`
opens it from the centre with draped edges, after a short hold; `ripple` opens a circle that
rings in and out; `ink-wipe` spreads a seeded blot; `torn-paper` uncovers it behind a
jagged seeded tear from the left; `press` holds 120 ms (the tack), then uncovers it from
the top while it settles; `seam` opens a slit along the middle from the left, then pulls it
open; `shutter` opens a six-bladed aperture that turns as it opens; `pixel-dissolve` shows
it block by block (16 × 9 blocks, eight steps) in a seeded order; `scroll-roll` uncovers it
upwards; `whip-pan` brings it in from the right with motion blur. Seeded transitions take
their seed from their id, so they look the same everywhere (the CSS is generated once);
an export carries their CSS only when one of its pages uses them, as the kitsch ones.
Reduced motion: a 200 ms fade, as every transition.

PowerPoint: the native ones are written as their PowerPoint 2010 or 2013 element inside
`mc:AlternateContent`, with their nearest PowerPoint 2007 transition as the fallback:
`zoom-through` `p14:flythrough` (zoom), `page-curl` `p15:prstTrans prst="pageCurlDouble"`
(wipe), `curtains` `p15:prstTrans prst="curtains"` (split), `ripple` `p14:ripple`
(circle), `gallery` `p14:gallery` (push), `conveyor` `p14:conveyor` (push), `cube`
`p14:prism` (push), `press` `p15:prstTrans prst="peelOff"` (wipe), `pop-up-page`
`p15:prstTrans prst="origami"` (fade); import reads them back to these ids. The signature
transitions are written as their fallback (the PPTX column) and listed in the export
notice: `ink-wipe` fade, `torn-paper` split, `seam` split, `shutter` circle,
`pixel-dissolve` dissolve, `scroll-roll` wipe, `whip-pan` push. None has been opened in
PowerPoint yet (9.4); the OOXML schema check passes.

### 2.12 Camera

Page-level moves (section 5). The camera transforms the whole page except elements whose
`depth` is null (fixed: texture, page furniture), scaled by each layer's depth.

| Id · batch        | Looks like                                                                      | Params (defaults)                                                                             | PPTX                                   |
| ----------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------- |
| `push-in` · B1    | Slow push towards the focus                                                     | `amount` 1.00 → 1.05, the page's time, `glide`                                                | layers: grow/shrink (approx) or static |
| `pull-out` · B1   | The reverse; ends at 1.00                                                       | 1.06 → 1.00                                                                                   | static                                 |
| `drift` · B1      | The camera slides sideways or upwards; layers parallax by depth                 | `amount` 1 % of the width for a layer at depth ±1 (far and near part by 2 %), the page's time | path per layer, distance × depth (5.4) |
| `descend` · H     | The camera travels down a tall page (iceberg memes, long infographics in video) | stops at each band 900 ms                                                                     | static                                 |
| `rack-focus` · B2 | Focus moves from one layer to another (blur by depth difference)                | `from` depth, `to` depth, 1200                                                                | static                                 |
| `shake` · H       | Short impact jolt (2.8)                                                         | 4 frames                                                                                      | static                                 |

### 2.13 Website and app interaction (section 6)

| Id · batch                 | Kind              | Looks like                                                                            | Params (defaults)              | Cost |
| -------------------------- | ----------------- | ------------------------------------------------------------------------------------- | ------------------------------ | ---- |
| `scroll-reveal` · B1       | scroll            | Any entrance plays once when its element enters the viewport (6.1)                    | threshold 15 % from the bottom | S    |
| `scroll-parallax` · B1     | scroll            | Elements move against the scroll by depth (6.3)                                       | depth                          | S    |
| `hover-lift` · B1          | hover             | Rises up to 6 px, shadow deepens; `distance` 0 is the shadow alone (9.31)             | `micro`, `spring-snappy`       | S    |
| `hover-zoom` · B1          | hover             | The picture scales 1.05 inside its frame (the frame stays)                            | `micro`                        | S    |
| `hover-fill` · B1          | hover             | The button fills with its accent from the pointer's entry side; text colour inverts   | `micro`                        | S/M  |
| `hover-tilt` · B3          | hover             | The card tilts up to 4° towards the pointer with a sheen                              | `micro`                        | M    |
| `hover-underline` · B1     | hover             | Nav links draw an underline from the left (leaves to the right)                       | `micro`                        | S    |
| `sticky-stack` · B3        | scroll            | Cards stick at the top and the next card slides over, the covered one scaling to 0.96 |                                | S    |
| `pin-scrub` · B3           | scroll            | A section pins while scrolling steps through its items (6.5)                          |                                | M    |
| `scroll-scrub` · B3        | scroll            | A section's timeline is played by scroll position (6.6)                               |                                | M    |
| `h-scroll` · B3            | scroll            | A gallery scrolls sideways while the page scrolls down                                |                                | M    |
| `infinite-zoom` · B3       | loop              | The picture zooms on into a copy of itself nested at its focus (9.12)                 | `ratio` 3, `fx` 50, `fy` 50    | L    |
| `tap-press` · B3           | tap               | App: scales to 0.97 on press, the whole button (`micro`, 9.18)                        |                                | S    |
| `shared-axis` · B3         | screen transition | App: forward slides 30 px and fades (Material's shared axis); back reverses           | 300 ms                         | S    |
| `container-transform` · B3 | screen transition | App: a tapped card grows into the next screen                                         | 360 ms                         | M    |
| `fade-through` · B3        | screen transition | App: tab switch, out 90 ms then in 210 ms                                             | 300 ms                         | S    |

Built (9.11, which decides where it differs): `scroll-scrub`, `pin-scrub`, `sticky-stack`,
`h-scroll`, `hover-tilt`, and beside them `fixed-backdrop`, `scroll-theme`, `scroll-fade` and
`scroll-value`.

### 2.14 Batch 4

Built 2026-10-22 (9.14 decides where it differs from this table).

| Id                  | Kind     | Looks like                                                                                                                                          | Notes                                                                                                                                                                                  |
| ------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shader-bg` · B4    | loop     | A slow generative background behind the page: one of ten presets we own (aurora, mesh gradient, flow field, film grain, chrome, clouds, caustics …) | A small WebGL fragment shader, loaded only where a page uses it; colours from the template palette; static exports, PPTX and reduced motion get a still frame or the designed gradient |
| `turntable-3d` · B4 | loop     | A picture or product shot swings on a turntable in faux 3-D: a card in perspective with a light glint sweeping across it                            | No 3-D model and no GLB: the batch-2 turn fields (`rx`, `ry`) and a glint part; PPTX left out                                                                                          |
| `axis-morph` · B4   | entrance | The letters change shape into place: a variable font's axes move from `from` (thin and narrow) to the text's own (glyphaus's mastheads)             | `fontStretch`, `fontWeight` and `fontVariation` (docs/spec/fonts.md, Italics and variable axes); as a loop it breathes from the text's own to `from` and back                          |
| `axis-lens` · B4    | hover    | A lens swells the letters near the pointer: heavier, wider, lifted (glyphaus's hero)                                                                | As a loop the lens drifts on a seeded path; the text at rest is the text as designed                                                                                                   |

### 2.15 Exits

The kept exits stay for hand use and PowerPoint parity. Auto-animate writes exits only in
video and stories, and only where a transition would cut through a still-moving element: the
title's `text-rise` reversed (`text-sink`, 400 ms, `leave`) before a `fade` or `cut`, so a
reel's pages hand over like titles in an edit. Effects with an entrance form have their exit
form as the time-reversed sample with `leave` easing (`<id>-out`), which costs nothing extra
to build; only those auto-animate uses are listed in the Animate panel.

---

## 3. Style signatures: motion families

The innovation. A template's motion should belong to how its picture was **made**: a
woodcut is inked by a roller and pressed, a risograph's colour plates slide into register,
a cross-stitch is stitched cell by cell, a paper pop-up stands up, a neon tube flickers on,
a chalk title is written. Generic effects carry the structure (section 4); the family
supplies the hero moment, the transition and, where it fits, a loop.

The 1,097 styles group into **64 motion families**. Each family gives:

- **Entrance:** the signature entrance for the page's hero element (the picture first,
  else the title), with parameters; a variant per member where the medium differs;
- **Transition:** the family's page transition (the deck's primary, section 7.5);
- **Loop:** optional, for video, stories, website heroes and the families that loop;
- **Fits / never:** generic effects that sit well with it, and those it must not use.

### 3.1 How a style finds its family

1. A template's family comes from its first style that is not a profession style
   (`prof-*`); with only profession styles, from the profession tier (3.13).
2. A style's family: its explicit entry in `packages/artboard/src/animation/data/families.json` (the
   members listed in 3.3 to 3.13); else the default of its stylepick taxonomy category
   (3.2); a test checks that every id in `stylepick/data/styles.json` resolves
   (`every style resolves to one motion family`).
3. Looks refine the choice inside the family (section 7.3); they never change the family,
   with two exceptions: the `printmaking` look selects the template's print family when
   its style is not a print style but its pictures are prints (the style is then a mood
   such as `wabi-sabi`), and the `textile` look selects `stitch-textile` or `weave-knit`
   by the template's tags.
4. A **secondary family** may lend one effect: a template whose second style is in
   another family may use that family's entrance for its second hero element (a
   `collage` + `woodcut` reel prints its pictures and tapes its notes).
5. The humour families (3.12) are chosen only by their own styles or by tags such as
   `parody`, `meme`, `90s`, `retro web`, `under construction`; `pixel`, `y2k` and
   `vaporwave` stay in their families unless such tags are present.

### 3.2 Taxonomy defaults

The stylepick taxonomy category (`styles.json` field `category`) gives the default family;
3.3 to 3.13 list the members that differ.

| Taxonomy category                           | Default family      | Taxonomy category                                | Default family     |
| ------------------------------------------- | ------------------- | ------------------------------------------------ | ------------------ |
| photography/light-and-genre                 | photo-editorial     | crafts-folk/paper-craft                          | paper-layers       |
| photography/camera-technique                | photo-editorial     | crafts-folk/embroidery-lace                      | stitch-textile     |
| photography/film-analog                     | photo-film          | crafts-folk/knitting-fibre                       | weave-knit         |
| photography/historical-processes            | photo-process       | crafts-folk/weaving-carpets                      | weave-knit         |
| photography/scientific-unusual              | photo-process       | crafts-folk/beads-baskets-stone                  | weave-knit         |
| painting/watercolour-gouache                | watercolour         | crafts-folk/dyed-printed-cloth                   | dye-cloth          |
| painting/oil-acrylic-tempera                | oil-paint           | crafts-folk/ceramics-glass                       | tile-glass-ceramic |
| painting/pastel-crayon                      | pastel-crayon       | crafts-folk/wood-metal-lacquer                   | wood-metal-craft   |
| painting/east-asian-painting                | ink-wash            | crafts-folk/toys-play                            | toy-clay           |
| painting/decorative-wall                    | folk-painting       | crafts-folk/folk-painting                        | folk-painting      |
| drawing/tonal-drawing                       | pencil              | crafts-folk/ornament-patterns                    | geometric-ornament |
| drawing/line-drawing                        | pen-line            | architecture-interiors/architectural-ornament    | geometric-ornament |
| drawing/technical-drawing                   | technical           | architecture-interiors/(other four)              | architecture       |
| drawing/doodle-cartoon                      | doodle-cartoon      | graphic-design/modernist-graphic                 | swiss              |
| printmaking/relief-print                    | relief-print        | graphic-design/ornate-to-deco                    | art-deco           |
| printmaking/japanese-woodblock              | relief-print        | graphic-design/postmodern-graphic                | pop-maximal        |
| printmaking/intaglio                        | intaglio            | graphic-design/contemporary-graphic              | pop-maximal        |
| printmaking/screen-stencil                  | screen-print        | graphic-design/interface-styles                  | interface-ui       |
| printmaking/print-ephemera                  | ephemera            | graphic-design/vernacular-signage                | signage            |
| art-movements/ancient-medieval              | illuminated         | graphic-design/regional-retro                    | screen-print       |
| art-movements/renaissance-baroque           | classical-painting  | digital-internet/vector-3d                       | vector-flat        |
| art-movements/neoclassical-romantic-realist | classical-painting  | digital-internet/generative                      | generative         |
| art-movements/impressionism-symbolism       | impressionist       | digital-internet/internet-aesthetics             | digital-neon       |
| art-movements/early-modernism               | expressive          | digital-internet/pixel-retro-computing           | pixel-retro        |
| art-movements/geometric-abstraction         | constructivist      | animation-comics-games/western-comics            | comics             |
| art-movements/postwar-abstraction           | expressive          | animation-comics-games/anime-manga               | anime-game         |
| art-movements/pop-to-contemporary           | pop-maximal         | animation-comics-games/game-art                  | anime-game         |
| art-movements/regional-modernisms           | expressive          | animation-comics-games/western-animation         | doodle-cartoon     |
| art-movements/naive-outsider                | folk-painting       | animation-comics-games/experimental-animation    | toy-clay           |
| aesthetics-subcultures/cores-cozy           | atmosphere          | animation-comics-games/picture-books             | picture-book       |
| aesthetics-subcultures/settings-moods       | atmosphere          | literature-mood/chinese-literature               | ink-wash           |
| aesthetics-subcultures/dark-gothic          | dark-gothic         | literature-mood/japanese-korean-literature       | ink-wash           |
| aesthetics-subcultures/pop-youth            | pop-maximal         | literature-mood/classical-european               | classical-painting |
| aesthetics-subcultures/punk-futures         | digital-neon        | literature-mood/nineteenth-century               | classical-painting |
| professions/\*                              | professional (3.13) | literature-mood/modern-literature                | quiet-minimal      |
|                                             |                     | literature-mood/genre-fiction, world-oral-poetic | by member (3.11)   |

Template counts below are by the template's first non-profession style (7,214 templates,
2026-10-21); they show where the work pays.

### 3.3 Photography (7 families, 1,814 templates)

| Family · templates | Members (beyond the default)                                                                                                                      | Signature entrance                                                                                                                                                                                                                                                                                   | Transition                                                           | Loop                            | Fits · never                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `photo-editorial`  | photo-editorial, photo-golden-hour, photo-architecture, photo-typology, photo-large-format, photorealism                                          | **Breathing photograph:** the hero picture `focus-in` (900) under a `ken-burns` that never stops; with a cut-out, `depth-parallax` (the subject 0.4 nearer than its ground) under a `drift` camera                                                                                                   | `parallax-push` (cut-outs), else `push` at 900                       | `ken-burns`                     | Fits `text-rise`, `iris` for portraits, `colour-in` for archive pictures. Never stop-motion, line-boil, squash-pop, neon, glitch |
| `photo-aerial`     | photo-aerial (most are overhead flat lays), photo-tiltshift                                                                                       | **Laid on the table:** cut-out objects slide in from the nearest page edge with a small rotation settle and a tightening shadow (`drop`, `from: edge`); a plain overhead photo starts from a `pull-out` (1.10 → 1.00, 1.5° rotation settling) as if the camera rises from the table                  | `zoom-through` into a picture of the next page, else `parallax-push` | `drift` (top-down, slow)        | Fits `route-draw`, `contour-rise` on maps, `grid-ripple` for flat-lay grids. Never squash-pop, text-pop                          |
| `photo-studio`     | photo-studio, photo-flash, photo-highkey, photo-macro, photo-highspeed, west-african-studio-portrait; **low-key variant:** photo-lowkey, photo-bw | High key: **strobe** `light-sweep` across the product. Low key: **light pool** `spotlight` from the subject, then the text lit by the same light (fade with brightness)                                                                                                                              | `shutter`; low key: `fade` through black                             | none (`sheen` once on products) | Fits `scale-in` on products, `hover-zoom`. Never ink, chalk, stop-motion, confetti                                               |
| `photo-cinematic`  | photo-cinematic, photo-gel-light, photo-longexposure, photo-icm, photo-double                                                                     | **Opening shot:** letterbox bars slide in (camera param `letterbox` 2.39:1, 600), slow `push-in`, title `text-blur` by word                                                                                                                                                                          | `whip-pan`, `film-burn` at section changes                           | `push-in`                       | Fits `rack-focus`, `text-blur`. Never squash-pop, highlighter, kitsch                                                            |
| `photo-film`       | photo-film, photo-instant, photo-lomo, photo-slide-film, technicolor, direct-on-film                                                              | **Darkroom:** `film-develop`; instant photos `polaroid`                                                                                                                                                                                                                                              | `film-burn`                                                          | `gate-weave`                    | Fits `tape`, `colour-in`, `typewriter` captions. Never glass-focus, neon, decode                                                 |
| `photo-process`    | the historical processes and photo-infrared, photo-sem, photo-thermal, photo-xray                                                                 | **The process itself:** cyanotype `film-develop` with `tone: cyan` from white (a sun print darkening); daguerreotype `sheen` (mirror plate); hand-tinted and autochrome `colour-in`; chronophotography a `stop-motion` frame strip; solarized `film-develop` with `curve: negate`; scientific `scan` | `circle` (a vintage iris); scientific `scan` wipe                    | none                            | Fits `typewriter` labels, `draw-on` callouts. Never pop, confetti                                                                |
| `photo-screen`     | photo-webcam, photo-screen-moire (also borrowed by the humour families)                                                                           | **Bad connection:** `pixel-resolve` from 16 px, a frame or two dropped (`on-threes`)                                                                                                                                                                                                                 | `pixel-dissolve`                                                     | none                            | Fits `glitch-in`. Never elegant fades                                                                                            |

### 3.4 Painting (9 families, about 900 templates)

| Family · templates         | Members (beyond the default)                                                                                                                                                                                                                                                                                                                                                              | Signature entrance                                                                                                                                                  | Transition                                | Loop                                | Fits · never                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `watercolour` · 151        | watercolor, alcohol-ink, company-painting, silk-painting, bistre-wash, bengal-school, indochina-school, turkish-ebru (`marble` swirl), acrylic-pour                                                                                                                                                                                                                                       | **Wet bloom:** `ink-bleed` `medium: water`, 2–3 origins in the picture's light areas, a darker rim as the wash dries                                                | `ink-wipe` (water)                        | none; `fall-loop` petals by subject | Fits `text-blur`, `focus-in`. Never block-slam, grid-slide, glitch, stomp                                 |
| `gouache` · 615            | gouache-flat                                                                                                                                                                                                                                                                                                                                                                              | **Matte strokes:** `brush-reveal` `edge: matte`, 3 strokes along the picture's long side; flat shapes `scale-in`; titles `text-rise`                                | `brush-wipe`                              | `float` on small cut-outs           | Fits `draw-on`, `route-draw`, `count-up`, `iris`. Never glitch, neon, film-burn                           |
| `oil-paint` · 52           | oil-impasto, alla-prima, tempera-realism, encaustic, velvet-painting, paint-on-glass, monotype                                                                                                                                                                                                                                                                                            | **Loaded brush:** `brush-reveal` `edge: impasto` with a raking-light relief that flattens as it dries (400 ms after each stroke)                                    | `brush-wipe` (1100)                       | `ken-burns` slow                    | Fits `focus-in`. Never pixel, neon, tape                                                                  |
| `pastel-crayon` · 202      | crayon-book, oil-pastel, pastel, child-drawing-color, child-drawing-mono, finger-paint                                                                                                                                                                                                                                                                                                    | **Colouring in:** `scribble-in` (a little outside the lines), outlines `line-boil`                                                                                  | `page-curl` (sketchbook)                  | `line-boil`                         | Fits `text-pop`, `wiggle`, `squash-pop`. Never grid-slide, sheen, glass                                   |
| `ink-wash` · 27            | ink-wash, xieyi, literati, gongbi, blue-green-landscape, song-academy, wu-school, jimo, haipai, haipai-jinshi, lingnan, nihonga, kano-school, rinpa (with gold `sheen`), yamato-e, bada-shanren, yangzhou-eccentrics, true-view-landscape, pocai, ink-blot, calligraphy, hurufiyya, the Chinese and Japanese-Korean literature moods                                                      | **Ink in rice paper:** pictures `ink-bleed` `medium: ink`; the title `brush-write`; a red seal `stamp` lands last when the page has a seal or small square red mark | `scroll-roll`, else `ink-wipe`            | `drift` (mist), slow                | Fits `scroll-unroll`, `text-blur`. Never squash-pop, neon, glitch, confetti, count-up flourish            |
| `impressionist` · 10       | impressionism, pointillism (`dab-in dot`), postimpressionism, nabis, cloisonnism, skagen-painters, heidelberg-school                                                                                                                                                                                                                                                                      | **Dabs of light:** `dab-in` short strokes                                                                                                                           | `dissolve` (dab-shaped, 1000)             | `ken-burns`                         | Fits `focus-in`. Never stomp, glitch                                                                      |
| `expressive` · few         | expressionism, fauvism, die-bruecke, blaue-reiter, abstract-expressionism, art-informel, cobra, tachisme, gutai, lyrical-abstraction, neo-expressionism, the regional modernisms by default                                                                                                                                                                                               | **Gesture:** `brush-reveal` `edge: dry`, 2 fast strokes (700)                                                                                                       | `brush-wipe` (600)                        | none                                | Fits `drip`. Never grid-slide, sheen, track-in                                                            |
| `classical-painting` · 27+ | renaissance, baroque (variant `spotlight`), mannerism, northern-renaissance, danube-school, rococo, dutch-still, academic-art, neoclassical, romantic, realism, luminism, hudson-river, barbizon, prerapha, nazarene, macchiaioli, mooi-indie, symbolism, tonalism, social-realism, regionalism, group-of-seven, ashcan, neue-sachlichkeit, trompe-loeil, grisaille, fresco, epic-fantasy | **Museum light:** `focus-in` (1400) with `ken-burns` at half speed; baroque and Dutch still life: `spotlight`                                                       | `fade` (1000), `gallery` between sections | `ken-burns`                         | Fits `track-in` captions. Never pop, tape, kitsch                                                         |
| `quiet-minimal` · 29+      | minimalism, color-field, light-space, post-minimalism, dansaekhwa, mono-ha, zero-group, spatialism, conceptual-art, land-art, arte-povera, wabi-sabi, japandi, scandi, shaker, quiet-luxury, cycladic-whitewash, lit-haiku, the modern literature moods                                                                                                                                   | **Stillness:** opacity with an 8 px rise, 900, staggers 150; the hero picture holds still for 300 ms before anything else                                           | `fade` (800)                              | none                                | Fits only `rise`, `fade`, `blur-in`, `ken-burns` at 1.03. Never pops, loops, signatures of other families |

### 3.5 Drawing (7 families, about 1,000 templates)

| Family · templates     | Members (beyond the default)                                                                                                                                  | Signature entrance                                                                                                                                                                        | Transition                                                               | Loop                  | Fits · never                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------- | -------------------------------------------------------------------- |
| `pencil` · 342         | colored-pencil, graphite, charcoal (`smudge`: the hatch mask blurred 3 px), trois-crayons, silverpoint, carbon-dust, frottage (`hatch-in` at 0° as a rubbing) | **Hatching:** `hatch-in`, tone built in two layers                                                                                                                                        | `page-curl` (sketchbook)                                                 | none                  | Fits `underline-draw` (pencil), `draw-on`. Never neon, glitch, sheen |
| `pen-line` · 328       | pen-line, marker-sketch, brush-pen, ballpoint, continuous-line (one `draw-on` path), monoline, pen-flourish, hand-lettering (`brush-write`), rotoscope        | **Inking:** inlined SVG art and lines `draw-on` at constant pen speed; raster drawings `scribble-in` with `line: 2 px, density: 2.5` (inking hatches); titles get a hand `underline-draw` | `brush-wipe` `edge: pen` (one marker stroke)                             | `line-boil` (marker)  | Fits `highlighter`, `annotate`. Never glass, sheen                   |
| `chalk` · 38           | chalkboard, pavement-chalk; whiteboard documents borrow it                                                                                                    | **Written in chalk:** titles `chalk-write`, pictures `scribble-in` chalk grain, key words `underline-draw` chalk                                                                          | `eraser-wipe`                                                            | none                  | Fits `typewriter` for formulas. Never glass, neon, photo effects     |
| `doodle-cartoon` · 351 | bold-cartoon, naive-doodle, pattern-doodle, caricature, rubberhose, tv-cartoon, web-vector-cartoon, upa                                                       | **Bouncy ink:** `squash-pop` for pictures and stickers, outlines `line-boil`                                                                                                              | `circle` closing on the subject then opening (cartoon iris, `overshoot`) | `line-boil`, `wiggle` | Fits `text-pop`, `confetti`. Never grid-slide, film, spotlight       |
| `technical` · 95       | blueprint, patent, architectural-wash, manual-line, product-design-sketch, fashion-flat, storyboard-sketch, cad-render, circuit-board, wireframe              | **Construction:** `blueprint-build` (grid, construction lines past their ends, dimensions, fill)                                                                                          | `grid-push`                                                              | none                  | Fits `draw-on`, `decode` for codes. Never stop-motion, tape          |
| `cartographic` · 79    | cartographic, contour-lines                                                                                                                                   | **The route:** `route-draw` with a follower when a route exists, else `contour-rise`; map pictures `ken-burns` towards the first pin                                                      | `parallax-push`; `zoom-through` into a map pin                           | `drift`               | Fits `iris` on pins, `count-up` distances. Never squash-pop          |
| `natural-history` · 94 | botanical, pressed-flowers, antaimoro-paper, curiosity-cabinet, stipple-dotwork                                                                               | **Specimen plate:** the picture `focus-in`, then its callout leaders `draw-on` with labels after each; inlined SVG plants grow (stems `draw-on`, leaves `scale-in` from their base)       | `page-curl` (field notebook)                                             | `breeze`              | Fits `typewriter` for Latin names. Never neon, glitch                |

### 3.6 Printmaking (5 families, about 800 templates)

| Family · templates      | Members (beyond the default)                                                                                                                                                                                                                                                 | Signature entrance                                                                                                                       | Transition                                        | Loop | Fits · never                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---- | -------------------------------------------------------------------- |
| `relief-print` · 434    | woodcut, wood-engraving, zine-woodcut, nature-print, collagraph, cordel, lubok, cukil-woodcut, dong-ho, modern-woodcut-cn, inuit-stonecut-print, san-contemporary-print, block-print; **key-block variant:** ukiyo-e, shin-hanga, sosaku-hanga, chiaroscuro-woodcut, nianhua | **Ink roll:** `ink-roll`, two passes (speckled, then solid). Key-block variant: `key-block` (line, then colour blocks, bokashi on skies) | `press`                                           | none | Fits `stamp`, `text-rise`, `count-up`. Never blur, glass, neon       |
| `intaglio` · 166        | etching, drypoint, mezzotint (`hatch-in` reversed: burnished from dark to light), aquatint, chine-colle, scratchboard (white lines scratched out of black), guilloche, stipple                                                                                               | **Engraving:** `hatch-in` fine lines; the hero picture `pull-print`                                                                      | `press`                                           | none | Fits `track-in`. Never pop, tape                                     |
| `screen-print` · 179    | risograph, gig-poster, halftone-pop (`halftone-develop` `keep`), pochoir, litho-poster, puerto-rican-silkscreen, surf-retro, the regional-retro posters, two-colour designs                                                                                                  | **Plates in register:** `plate-register` (2–3 plates from the palette)                                                                   | `plate-slide`                                     | none | Fits `halftone-develop`, `grid-ripple`. Never blur, glass, spotlight |
| `newsprint-xerox` · 16+ | xerox-zine, newsprint, spot-colour-newsprint, spirit-duplicator, thermal-print (receipts feed out: `fly-up` on twos, line by line), lit-beat                                                                                                                                 | **Copier pass:** pictures `scan` with toner grain; newsprint photos `halftone-develop`                                                   | `torn-paper`                                      | none | Fits `typewriter`, `stamp`. Never sheen, glass                       |
| `ephemera` · few        | letterpress (`carve` impression), foil-stamp (`sheen`), blind-emboss (`carve`), postage-stamp, rubber-stamp, cuban-cigar-label, eastern-europe-matchbox                                                                                                                      | **Impression:** `stamp` (rubber, postage cancel) or `carve` (pressed into the paper)                                                     | `cover` (the next card slides over with a shadow) | none | Fits `track-in`, `sheen`. Never glitch                               |

### 3.7 Paper and craft (10 families, about 1,000 templates)

| Family · templates         | Members (beyond the default)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Signature entrance                                                                                                                                                        | Transition                                                            | Loop                             | Fits · never                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------- |
| `paper-layers` · 266       | paper-layers, paper-sculpture, pop-up-book (`fold-up`), quilling (`draw-on` coils), lokta-paper                                                                                                                                                                                                                                                                                                                                                                                                                   | **Layers stack up:** `layer-stack` back to front; pop-up books `fold-up`                                                                                                  | `pop-up-page`                                                         | `float` (hanging pieces)         | Fits `drop`, `parallax-push`. Never glitch, neon, blur              |
| `fold-cut` · 32+           | origami (`fold-unfold`), cardboard (`fold-unfold`: a box opening), jianzhi, wycinanki, scherenschnitt, papel-picado (`cut-unfold` + `breeze`), the packaging-inspired look                                                                                                                                                                                                                                                                                                                                        | **Unfolding:** `cut-unfold` for symmetrical cuts, `fold-unfold` for folds                                                                                                 | `split` (from the centre, like a sheet opened)                        | `breeze` (papel picado)          | Fits `drop`. Never blur, glass                                      |
| `collage-scrapbook` · 269  | collage, scrapbook-journal, tissue-paper-collage, cutout-animation, butterfly-wing-collage, sticker-bomb, dada                                                                                                                                                                                                                                                                                                                                                                                                    | **Pinned to the page:** pictures `cutout-drop` or `torn-reveal`, notes and photos `tape`, dates `stamp`, all on twos (`stop-motion`)                                      | `torn-paper`                                                          | none; `float` on stickers        | Fits `highlighter`, `annotate`, `polaroid`. Never glass, grid-slide |
| `stitch-textile` · 66      | embroidery, cross-stitch, sashiko, kantha, phulkari, bojagi, zardozi, bobbin-lace, oya-lace, lefkara-lace, abomey-applique, amish-quilt, ralli-quilt, tivaevae, arpillera, guna-mola, punch-needle, tatreez, suzani, matyo, miao-embroidery, rajasthani-mirror, and the rest of embroidery-lace                                                                                                                                                                                                                   | **Stitched:** `stitch` (`cross` for cross-stitch, tatreez, matyo; `running` for sashiko, kantha, quilts; `satin` for embroidery); titles get a `stitch` running underline | `seam`                                                                | none                             | Fits `pattern-grow`. Never blur, glitch, neon                       |
| `weave-knit` · 16+         | the weaving-carpets styles, knit, aran-knit, fair-isle (`weave` `kind: knit`, rows bottom-up), crochet, macrame, felt, the beads-baskets styles (beadwork: `dab-in dot`; baskets: `weave` spiral)                                                                                                                                                                                                                                                                                                                 | **Woven in:** `weave`                                                                                                                                                     | `blinds` (strips)                                                     | none                             | Fits `pattern-grow`. Never glass                                    |
| `dye-cloth` · few          | batik, shibori, spiral-tie-dye, adire, bandhani, the ikats, mudcloth, kalamkari, toile, chita-print, kanga-cloth, wax-print, shweshwe, blaudruck, katazome, provencal-print, finnish-floral, tapa                                                                                                                                                                                                                                                                                                                 | **Dye wicks in:** `ink-bleed` `medium: dye` from seeded fold lines (tie-dye spirals from the centre); repeated block prints `stamp` row by row                            | `ink-wipe` `medium: dye` from the bottom (a dye bath)                 | none                             | Fits `weave`. Never glitch                                          |
| `tile-glass-ceramic` · 10+ | mosaic, azulejo, moroccan-zellige, iznik, cement-tiles, trencadis, terrazzo, porcelain-shard-mosaic, portuguese-pavement, soviet-mosaic, sg-mosaic-playground; **glass:** stained-glass, verre-eglomise, bohemian-glass, hebron-glass, millefiori, capiz-window, cuban-medio-punto, aineh-kari, sheki-shebeke; **ceramic:** drip-glaze-stoneware (`drip`), goryeo-celadon, delft, talavera, ceramic-blue, kintsugi (gold seams `draw-on` + `sheen`), sgraffito-pottery (`hatch-in` scratched), the pottery styles | Tiles `tile-flip`; glass `lead-light`; glaze `drip`                                                                                                                       | `pixel-dissolve` with the tile size; glass: `fade` with a light bloom | none                             | Fits `pattern-grow`. Never stop-motion                              |
| `wood-metal-craft` · 8+    | wood-relief and the carving styles (`carve`), lacquer, maki-e, myanmar-lacquer, carved-cinnabar-lacquer (`sheen`), the inlay styles, the silver and brass styles (`sheen`), cloisonne (`lead-light`), pyrography (`ink-bleed` `medium: burn`), marquetry (`tile-flip` by piece), kisii-soapstone, malachite-carving, steampunk, clockpunk, dieselpunk                                                                                                                                                             | Relief `carve`; metal and lacquer `sheen`                                                                                                                                 | `cover` (a sliding panel)                                             | `rotate-loop` on gears and dials | Fits `track-in`. Never pixel, glitch                                |
| `toy-clay` · 114           | toy-diorama, clay, blind-box, toy-bricks (`iso-build`), dymkovo, wire-toy, balloon, himmeli, wau-kite, papier-mache, vejigante-mask, gothic-stopmotion, the experimental-animation default                                                                                                                                                                                                                                                                                                                        | **Stop-motion set:** pictures `drop` and stickers `squash-pop`, all on twos; dioramas with cut-outs `depth-parallax` under a `drift`                                      | `parallax-push` on twos                                               | `float` (bob)                    | Fits `text-pop`, `confetti`. Never ink, blur, grid-slide            |
| `puppet-stage` · 5+        | shadow-puppet, wayang, silhouette-animation, theatre-backdrop, vintage-circus, the theatrical look                                                                                                                                                                                                                                                                                                                                                                                                                | **Lights up:** `backlight`                                                                                                                                                | `curtains`                                                            | `breeze` (a puppet's sway)       | Fits `spotlight`. Never glass, pixel                                |

### 3.8 Ornament, folk and building (4 families)

| Family               | Members (beyond the default)                                                                                                                                                                                                                                                            | Signature entrance                                                                                                                         | Transition                                                      | Loop                             | Fits · never                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------- |
| `geometric-ornament` | islamic-geometric, kolam (dots `scale-in`, then the line loops `draw-on` around them), celtic, ethiopian-harag-interlace, jali-screen, mashrabiya, kumiko, muqarnas, tezhip, kamon, georgian-ornament, greek-geometric, the pattern-field look                                          | **Constructed by symmetry:** `pattern-grow`                                                                                                | `circle` with a 30° turn (a kaleidoscope)                       | `rotate-loop` (60 s) on rosettes | Fits `draw-on`, `sheen` on gold. Never stop-motion, squash |
| `folk-painting`      | the folk-painting styles, naive-painting, haitian-naive, outsider, primitivism, mexican-mural, the painted walls (ndebele, kassena, oualata, litema, asiri, dunhuang), rosemaling, khokhloma, zhostovo, lianpu-pattern, pysanka, silleta-flowers, alebrije                              | **Motifs bloom:** `dab-in` `shape: petal`, each motif from its centre outwards; dot traditions (warli, aboriginal-style dots) `dab-in dot` | `brush-wipe`                                                    | `breeze`                         | Fits `pattern-grow`. Never glass, glitch                   |
| `illuminated`        | the ancient-medieval styles, cave, egyptian, greek-vase, roman-wall-painting, persian-miniature, mughal, ottoman-miniature, rajput, tempera-gold, mesopotamian, the manuscript-inspired look, lit-persian-classical-poetry, lit-sufi-poetry, lit-arabic-frame-tales, lit-sanskrit-kavya | **Illumination:** the initial or ornament `draw-on` in ink, gold areas `sheen`, then pigments `paint-fill`; text `text-rise`               | `page-curl` (heavy vellum, 1200)                                | none                             | Fits `brush-write` initials. Never pop, neon               |
| `architecture`       | the historic, modern, vernacular and interiors styles (except those in quiet-minimal, art-deco and pop-maximal), brutalist (`block-slam` slabs), the architectural-illustration look                                                                                                    | **Built:** `build-up` course by course; drawings `blueprint-build`; photos a vertical `ken-burns` (tilt up a façade)                       | `push` upwards (an elevator); `blinds` (shutters) for interiors | none                             | Fits `grid-slide`. Never squash-pop                        |

### 3.9 Graphic design (10 families, about 700 templates)

| Family · templates     | Members (beyond the default)                                                                                                                                                                                                                                                                                                                                                   | Signature entrance                                                                                                                                                            | Transition                                                                 | Loop                           | Fits · never                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------ |
| `swiss` · 213          | swiss, german-modern, jp-modernist, italian-modern-graphics, dutch-graphic-design, isotype (pictograms count in: `grid-ripple` by row, `scale-in` 200 each), transit-wayfinding (`route-draw` coloured lines, station dots pop), the modular-grid look                                                                                                                         | **On the grid:** the hairline grid shows for 600 ms, then `grid-slide` on one axis, exactly one grid unit; staggers are strict multiples of 80                                | `grid-push`                                                                | none                           | Fits `text-rise`, `count-up`, `chart-grow`. Never wobble, stop-motion, overshoot, blur, rotation |
| `constructivist` · 10+ | bauhaus, constructivism (15° diagonals), de-stijl, suprematism, futurism, vorticism, rayonism, cubism, purism, precisionism, plakatstil, polish-poster, supergraphics, atomic, hard-edge, neo-concrete, brazil-concrete, geo-abstract, orphism, arte-madi, constructive-universalism, op-art and kinetic (loop `rotate-loop` on concentric rings, 40 s), the colour-block look | **Blocks slam:** `block-slam`; the headline lands last                                                                                                                        | `wipe` at the family's diagonal (15°)                                      | op-art only                    | Fits `grid-slide`. Never wobble, blur, tape                                                      |
| `art-deco` · 18        | art-deco, streamline, napier-art-deco, hollywood-regency, harlem-renaissance, empire-style                                                                                                                                                                                                                                                                                     | **Symmetry and gold:** rays and fans `fan-reveal` from the axis, frames `draw-on` from the centre outwards in mirrored pairs, titles `track-in`, gold `sheen` once at the end | `split` (doors from the centre)                                            | `sheen` every 8 s (video only) | Fits `iris` from the centre. Never wobble, tape, stop-motion, glitch                             |
| `art-nouveau` · 9+     | art-nouveau, arts-crafts, victorian, vienna-secession, mir-iskusstva, israeli-bezalel, biedermeier, lit-aestheticism, lit-decadent, lit-symbolist-poetry                                                                                                                                                                                                                       | **Whiplash growth:** ornament lines `draw-on` with `ink` easing as vines; windows `lead-light`; pictures `iris` with an organic (blob) mask                                   | `circle` (organic)                                                         | `breeze` on tendrils           | Fits `brush-write`. Never block-slam, glitch                                                     |
| `pop-maximal` · 30+    | pop art styles, memphis, acrylic-pop, dopamine, kidcore, maximalism, mcbling, disco, lowbrow, pattern-decoration, new-wave, polish-folk-modern, iranian-modern, desi-pop-graphics, pasifika-graphics, guochao, trinidad-carnival, junkanoo-fringe, kawaii, tropicalia, afrofuturism-art, airbrush, space-age-interior, american-diner                                          | **Pop:** `squash-pop` and `text-pop`, shapes `scale-in` with a 10° turn                                                                                                       | `circle` filled with the accent colour (a colour burst covers, then opens) | `wiggle`, `twinkle`, `float`   | Fits `confetti`, `halftone-develop`. Never spotlight, quiet fades                                |
| `neo-brutal` · 6+      | neo-brutalism, anti-design, grunge, rave-flyer, techwear                                                                                                                                                                                                                                                                                                                       | **Stomp:** `stomp`                                                                                                                                                            | cut with a page `shake`                                                    | `marquee` (websites)           | Fits `marquee`, `decode`. Never soft fades, blur, sheen                                          |
| `interface-ui` · 12+   | material (`scale-in` with elevation), glassmorphism (`glass-focus`), neumorphism (`rise` with the shadow growing from flat), skeuomorphic, bento-grid (`grid-ripple`), flat-tile-ui, long-shadow-flat, frutiger-aero (`glass-focus` + `mesh-drift`)                                                                                                                            | as listed per member                                                                                                                                                          | `push` with fade (shared axis, 500)                                        | `mesh-drift` (aero)            | Fits app motion (6.8). Never stop-motion, ink                                                    |
| `signage` · 5+         | neon and hk-neon-signage (`neon-on`, loop `neon-hum`), enamel-sign (`sheen`), sign-painting and the painted-vehicle styles (`brush-reveal` `edge: sign`, one-stroke lettering), filete-porteno and pinstriping (`draw-on` curls), route-66, egyptian-modern, chicha-poster, jamaican-dancehall, lagos-signage, lebanese-sign                                                   | per member as listed                                                                                                                                                          | `brush-wipe`; neon: `fade` through black with a flicker                    | `neon-hum` (neon)              | Fits `flip-board` prices. Never quiet fades                                                      |
| `vector-flat` · 471    | flat-vector, grain-vector, gradient-mesh (`mesh-drift`), corporate-flat                                                                                                                                                                                                                                                                                                        | **Built from shapes:** inlined SVG art `parts-reveal` (back to front, `scale-in` 300, stagger 40, at most 1.2 s); raster art `iris` from the subject; flat shapes `scale-in`  | `circle` filled with the accent colour                                     | `float`                        | Fits `count-up`, `chart-grow`, `route-draw`. Never film, ink                                     |
| `vector-3d` · 37+      | isometric (`iso-build`), soft-3d (`squash-pop` gentle), cel-3d, lowpoly and crystal-facet (`tile-flip` by triangle), voxel (`iso-build`), photoreal-cgi (`light-sweep`; later `turntable-3d`), early-raytrace, cad-render, blobject, hand-painted-3d-game, liquid-chrome                                                                                                       | per member as listed                                                                                                                                                          | `cube`                                                                     | `float`                        | Fits `depth-parallax`. Never ink, chalk                                                          |

### 3.10 Digital (3 families)

| Family         | Members (beyond the default)                                                                                                                                                                                                                                                                         | Signature entrance                                                                                 | Transition                                                    | Loop                                    | Fits · never                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| `digital-neon` | synthwave, vaporwave, y2k, cyberpunk, retro-futurism, cassette-futurism, seapunk, lunarpunk, cyber-temple, holographic, glitch (`glitch-in`), new-aesthetic, fui-hud (`decode` + corner brackets `draw-on`), y3k-acid, city-pop, lit-cyberpunk-fiction, lit-new-wave-sf, lit-golden-age-sf           | **Power on:** titles `neon-on`, panels `crt-on` or `decode`; synthwave floors `grid-scroll`        | `fade` through black with a flicker; glitch: `pixel-dissolve` | `neon-hum`, `grid-scroll`               | Fits `glitch-in`, `decode`. Never ink, stitch, tape          |
| `pixel-retro`  | pixel, pixel-8bit, dither-1bit, ascii (`decode` with the ASCII set), crt-screen (`crt-on`), lcd-segment, led-matrix, four-shade-handheld, retro-console-3d, vga-adventure, arcade, beige-electronics, fuse-beads                                                                                     | **Resolve:** `pixel-resolve`; sprites `squash-pop` on threes; text `typewriter` with a block caret | `pixel-dissolve`                                              | `blink` caret, sprite `float` on threes | Fits `flip-board`, `count-up` scores. Never blur, ink, sheen |
| `generative`   | generative, plotter-art (`draw-on` `plotter`), circle-packing (`scale-in` by size, small to large), truchet-tiles (`tile-flip`), voronoi-cells (`tile-flip` by cell), reaction-diffusion (`ink-bleed`), fractal-flame, raymarch-shader, auto-trace, point-cloud, gaussian-splat, photogrammetry-melt | **Computed:** plotter pens `draw-on` at constant speed with pen-up jumps; fields `ink-bleed`       | `pixel-dissolve` (seeded cell order)                          | `mesh-drift`; later `shader-bg`         | Fits `decode`. Never stop-motion, tape                       |

### 3.11 Animation, comics and moods (6 families)

| Family          | Members (beyond the default)                                                                                                                                                                                                                                                                                                  | Signature entrance                                                                                                                                                                                                                                                    | Transition                                         | Loop                                | Fits · never                                                |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------- |
| `comics` · 78   | ligne-claire (`paint-fill`: line art, then flat colour), us-comic, sunday-strip, underground-comix, webtoon (scroll reveal), painted-bd, manga, gekiga, kaiju, lianhuanhua                                                                                                                                                    | **Panel by panel:** panels appear in reading order 300 ms apart (`scale-in` from 0.98 with a 200 ms fade); speech and caption boxes `text-pop`                                                                                                                        | `push` (a page turn), albums `page-curl`           | none                                | Fits `halftone-develop`, `caption-slam` for SFX. Never blur |
| `anime-game`    | the anime-manga styles, chibi, game-concept, casual-game (`squash-pop`), gacha-art, visual-novel (dialogue `typewriter` in its box)                                                                                                                                                                                           | **Smear in:** `smear-in` (★ B2: a 200 ms fly with a motion-blur smear and a one-frame overshoot, as an anime smear frame); shoujo pictures with `twinkle` sparkles                                                                                                    | `whip-pan`                                         | `twinkle` (shoujo), `float`         | Fits `text-pop`. Never ink, chalk                           |
| `picture-book`  | picturebook-modern, storybook-classic, classic-feature-animation, lit-fairy-tale, lit-fable, lit-nonsense                                                                                                                                                                                                                     | **Storytime:** pictures `drop` gently (`spring-gentle`), characters then `float`; text `rise` by line, read-aloud pace (stagger 400)                                                                                                                                  | `page-curl`                                        | `float`, `twinkle`                  | Fits `fold-up`. Never glitch, stomp                         |
| `surreal-dream` | surrealism, magic-realism, metaphysical, dreamcore, liminal, hauntology, psychedelic (`rainbow-cycle` at 20 s), lit-magic-realism, lit-surrealist-poetry, lit-new-weird, lit-latin-american-boom                                                                                                                              | **Drifting in:** `blur-in` (1400) with a slow hue drift, then `float`                                                                                                                                                                                                 | `ripple`; matching shapes `morph`                  | `float`, `mesh-drift`               | Fits `shape-morph`. Never grid-slide, stomp                 |
| `dark-gothic`   | the dark-gothic styles, dark-academia, witchy, cryptidcore, lit-gothic-novel, lit-southern-gothic, lit-nordic-noir, lit-hardboiled, lit-golden-age-detective; film-noir uses `blinds` light                                                                                                                                   | **Candlelight:** `spotlight` with a `flicker`, text `text-blur`                                                                                                                                                                                                       | `fade` through black (1000)                        | `neon-hum` as candle flicker (warm) | Fits `drip` (horror). Never pop, confetti                   |
| `atmosphere`    | the settings-moods and cores-cozy styles not listed elsewhere (cottagecore, goblincore, fairycore, lofi, solarpunk, celestial, space, space-opera, underwater, nautical, tropical, italian-riviera, canadian-north, western, post-apocalyptic, boho, english-country, aussie-coastal), lit-utopia, lit-cli-fi, lit-desert-ode | **Weather:** a gentle `rise` for content, and the page's air as the signature: a `fall-loop` chosen by subject (snow for winter, petals for spring and weddings, leaves for autumn, bubbles underwater, `twinkle` stars for night and space, `float` bob for the sea) | `fade`; water `ripple`; landscapes `parallax-push` | the subject loop                    | Fits `ken-burns`. Never glitch, stomp                       |

Literature moods not listed go to: lit-pulp → screen-print; lit-steampunk-fiction →
wood-metal-craft; lit-afrofuturism → pop-maximal; lit-griot-oral-epic → folk-painting;
lit-futurist-poetry → constructivist; lit-dada-poetry → collage-scrapbook; the
classical-european and nineteenth-century moods → classical-painting; the rest of
modern-literature → quiet-minimal.

### 3.12 Humour families (owner requests, 2026-10-21)

Two families for the funny end of the library: deliberately bad, era-true and loud. They
use the same engine, the same reduced-motion rule (everything below is off or final under
reduced motion), the same flash limit (at most three flashes a second) and the rule that
continuous motion stops after 5 s or has the pause toggle (1.5). They never show real
trademarks, operating system logos, real products or real people: dialogs, windows,
badges and progress bars are drawn from the template's own palette as neutral grey
bevelled chrome, with made-up names.

| Family       | Members                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Signature entrance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Transition                                                                         | Loops                                                                                                   | Fits · never                                                                                                                                                        |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kitsch-web` | web1, retro-os, paint-program, net-art; planned: 90s desktop UI (grey bevelled windows), paint-program doodle, WordArt and clip-art office kitsch, pop-up ad parody, deliberately ugly clashing colours, glitter homepage. Borrowed by tag: y2k, vaporwave, pixel                                                                                                                                                                                          | **It's loading:** windows `window-drag` in choppy 8 fps steps; dialogs `popup-slam` and shake; titles `wordart-bounce`; clip-art `squash-pop` on threes; progress bars `stuck-progress` (99 %, hold, 100 %); "NEW!" labels `blink`; an "under construction" badge `rotate-loop` in `steps(8)`; paint-program doodles `draw-on` on threes with a jagged (unsmoothed) line                                                                                                                                                                                                                                                                                                                                                                                    | `checkerboard`, `blinds-tr`, `newsflash` (one per deck; joke decks may cycle them) | `blink`, `marquee`, `rainbow-cycle`, `glitter`, `stuck-progress`, `hourglass`; websites: `cursor-trail` | Fits `typewriter`, `pixel-resolve`, `flip-board` hit counters (`odometer`). Never smooth `settle` easing on its signature pieces, blur, quiet fades                 |
| `meme`       | elder-meme, cursed-image, deep-fried, ai-brainrot; planned: stick-figure comic, deliberately bad "soul painter" drawings, mouse-drawn, textbook doodles, napkin sketch, bad whiteboard diagrams, screenshot annotation (red circles and arrows), classic image-macro captions, screenshot of a screenshot, round-face sticker meme with big caption, gaudy livestream (red and gold, fireworks, flashing text), danmaku overlay, kaomoji and character art | By sub-style: **amateur drawings** (stick figures, mouse-drawn, napkin, textbook, soul painter, bad whiteboard) `draw-on` on threes with strong `line-boil` (2.5 px), crude `scribble-in` fills; **captions** `caption-slam` with a screen shake; **reaction pictures** `crash-zoom` onto the face; **screenshot annotation** `annotate` (a red circle or arrow in one stroke); **screenshot of a screenshot** a `pull-out` revealing each nested frame in turn; **deep-fried** `deep-fry` with `crash-zoom`; **round-face stickers** `squash-pop` then the caption slams; **livestream** `neon-on` red and gold, `fireworks`, gold text `blink` (≤ 3 flashes/s), `glitter`; **danmaku** `danmaku` over the picture; **kaomoji** `typewriter` then `wiggle` | hard cut with a page `shake`; `whip-pan`; `newsflash` for fake headlines           | `line-boil`, `deep-fry`, `danmaku`, `glitter`, `wiggle`                                                 | Fits `tier-drop`, `chat-pop`, `glow-up`, `stamp` ("APPROVED"). Never elegant: no `settle` fades on hero pieces, no `ken-burns`, no `sheen` (except livestream gold) |

The meme formats (two-panel comparison, tier list, alignment chart, starter pack, iceberg,
galaxy brain, bingo, joke flowchart or Venn, fake chat, fake error dialog, fake headline,
fake receipt, joke award) have content choreographies in 4.24.

### 3.13 Professional (1 family, two tiers)

Profession styles (`prof-*`) are conventions, not media. A template's family comes from its
other style (3.1); a template with only profession styles uses:

- **Calm tier** (finance-law-business, health-care, tech-industry, home-public-services):
  entrance `rise` and `text-rise`, data `count-up`, `chart-grow`, `progress-fill`;
  transition `push` (700); no loops. Never pops, stop-motion, ink, kitsch.
- **Warm tier** (food-drink, creative-services, retail-fashion-beauty,
  leisure-travel-events, education-culture-media): pictures `focus-in` with `ken-burns`,
  products `light-sweep`, cards `scale-in`; transition `parallax-push`; video loops
  `ken-burns`. Luxury, fragrance and jewellery use `track-in` and `sheen` (as art-deco).

---

## 4. Content choreographies

A choreography decides **what appears in which order and how it is grouped**; the family
and the deck's palette (7.5) decide **how** each piece moves. Notation: `S` the family's
signature entrance, `T` the palette's text effect, `P` its picture effect, `R` its line
effect (usually `draw-on` or `wipe`), `X` its transition, `L` its loop. Times are from the
page's start (after its transition) unless marked `+` (after the previous step's start).

### 4.1 Common rules

The v1 rules stay the base (docs/spec/editors.md, Auto-animate): units (cards, stat
groups, a picture and its caption, collections, timelines), what never animates, reading
order by recursive cuts, delays, the 3 s budget, at most three clicks, by-paragraph builds,
video timing. Auto layout's wrapper groups (no role, ids `<page>-al-<n>`;
docs/spec/auto-layout.md) are read through like a website's bands, so a migrated design
animates as its free layout did. v2 adds:

- **The hero.** Each page has one hero: the largest picture (15 % of the page or more), else
  the title, else the chart. The hero gets `S`; nothing else on the page does, except
  where a choreography below says so (a timeline's rail is `R`, not `S`).
- **Sweep-follow.** When the hero is revealed by a directional effect (wipe, ink roll, brush,
  scan, route), elements that overlap its area or sit along its axis appear as the reveal
  edge passes their centre, not on their own clock (labels on a cross-section, nodes on a
  route, captions on a strip).
- **Sync.** A number and the bar, ring or chart mark that shows it start together with the
  same easing and duration (`sync`); a label follows its figure by 300 ms (v1).
- **Clicks only build content.** In presentations, click steps reveal data groups,
  comparison sides, list items and process steps (v1's rule), never decoration.
- **One direction.** Directional effects on a page share one direction: the reading
  direction (left to right; right to left on right-to-left pages), or the family's axis.

### 4.2 Cover and title page (deck `title`, first pages of other categories)

1. 0: the hero picture `S` (a `scene` duration is allowed here); a ground picture gets the
   page camera instead (`push-in` or `drift`, 5).
2. +300 after the hero's first third: eyebrow `T` (fade 500).
3. +150: the title `T` by line (`text-rise` 900); in families with a title signature
   (chalk, ink-wash, neon, Art Deco, kitsch) the title takes `S` and the picture takes `P`.
4. +250: subtitle, date, presenter `rise` 120 apart.
5. Brand and logo last (`fade` 500), never before the title.

Budget 3.6 s. Transition into the cover (a show's first page, a video's first page): `fade`
from black 900 (v1).

### 4.3 Section divider (deck `section`)

The page that changes the subject gets the deck's second transition (`X2`, 7.5) and the
strongest signature use after the cover: the section number `count-up` or `flip-board`
when it is a number ("02", "Part III" stays a fade), then the heading `S` if the family has
a title signature, else `T`; an accent shape or rule `R` across. Nothing else. 2.0 s.

### 4.4 Title and bullets (deck `content`, `agenda`)

- Title `T` (700) at 0; body `rise` at +200.
- A `list` of 2–5 paragraphs builds by paragraph on click (v1); each paragraph `rise` 400
  (`text-rise` by line in families with a title signature). An `agenda` page's numbered
  items: the numbers `count-up` (0 → n, 300) with their text, 120 apart, with the page
  (an agenda is a map, not a reveal).
- A picture beside the text gets `P` at 0 (before the title, v1 order).

### 4.5 Data and stat groups (deck `stats`)

- A stat group: the figure `count-up` (or `odometer` in families that suit it, `flip-board`
  for times and prices), its label +300 (v1). A figure with a unit ring, bar or gauge beside
  it `sync`s it (`progress-fill`).
- Two or three groups: one click each (v1); four or more in one band: the band on one
  click, groups 100 apart (`grid-ripple` from the reading start).
- The largest figure on a page (1.5 times the others or more) is the hero: it counts with
  `S`'s easing and 1600 ms, its label after.

### 4.6 Chart

`chart-grow` (1200) as the hero when the chart is the page's largest element; its title and
axis labels first (`rise`), then the marks, then the legend (`fade`), then any callout or
annotation `R` at the mark it names. A chart with one highlighted series grows the others
first, the highlight last with `pulse` once. PowerPoint: wipe (the chart as one object).

### 4.7 Timeline, roadmap, route

Detection as v1 (a rail and three or more nodes along it), extended to a route: a
connector or ornament-line with a `path` that passes near three or more nodes (within 6 %
of the page), or a dashed path across a map picture.

1. 0: the title block (`T`), with the page.
2. +300: the rail or route `route-draw` at constant speed (600 px/s, at most 2600 ms; a
   straight rail 1200, as v1); a route gets a **follower**: a 16 px dot in the accent colour
   with a 3 px ring in the page colour, or the route's own icon when an icon or small
   picture sits at its start; the follower stops on the last node and stays (it is part of
   the final state only while the show plays; static exports leave it out).
3. Each node appears when the head passes it (`sync`): shapes `squash-pop` (or the family's
   `scale-in`), pictures `iris`, text `rise`; its labels follow +100 (v1's label rule).
4. A destination mark (a flag, a pin, a summit) `draw-on` 500 after the head arrives, then
   an optional `wiggle` loop (video, title pages).

Timelines play with the page in every category (v1); 4.0 s budget. A vertical timeline
draws top to bottom (`wipe from: top`). A Gantt chart's bars `progress-fill` row by row,
120 apart, after the time axis `R`.

### 4.8 Comparison (deck `comparison`, two-column pages, before and after)

Left side at 0, right side on click (presentations) or +600 (other categories). Matching
rows on both sides take the same effect. A before/after pair of pictures: the after
picture is revealed by a draggable-looking divider: `wipe` from the centre line with a
2 px rule riding the edge (`sweep-follow`), and in video the divider sweeps back to the
middle and rests (a "slider" reveal). Two-panel memes: 4.24.

### 4.9 Quote (deck `quote`, quote posts)

The quotation mark first (`scale-in` or the family's ornament `draw-on`, 400), the quote
`text-blur` by word in calm families or `text-rise` by line otherwise (900; long quotes by
line only), the attribution +500 (`rise`). A portrait beside it `iris` at 0. No click.

### 4.10 Team and person cards (deck `team`)

A collection of items with a picture and a name: `grid-ripple` from the reading start,
80 per step of grid distance; each portrait `iris` (round or shaped pictures) or `P`; the
name +150 `rise`, the role title +100. Twelve or more people: rows, not cells, 100 apart.
One person page: the portrait `S`, the name `T`, the bio `rise`.

### 4.11 Gallery

Three or more pictures of similar size: `grid-ripple` (diagonal), each `P` (`iris` when
round, `focus-in` otherwise), 100 apart; captions follow their pictures. A full-page
gallery in video keeps its grid (auto-animate never moves elements to new places) and gets
a slow `drift` camera.

### 4.12 Map

A map picture (a `cartographic` style picture, a picture whose subject is a map, or a
page with `location` texts over a picture): the map `ken-burns` towards the first pin
(`focus` at the pin), pins `drop` one by one from the reading start (or along a route,
4.7), labels follow; a route is 4.7. Website map sections: pins drop on scroll reveal,
the map does not parallax (it would misalign the pins).

### 4.13 Product showcase

A single cut-out product with a title and a price: the product `light-sweep` (or the
family's `S`), with `depth` 0.4 and a soft shadow that tightens as it lands; the name `T`;
the price `flip-board` or `count-up` when it is a number; feature callouts `R` (leader
lines `draw-on`) with their labels; the CTA last `scale-in`. Video: the camera `push-in`
1.00 → 1.06 on the product.

### 4.14 Pricing table

A collection whose items each hold a `price`: tiers left to right 120 apart (`rise`); the
featured tier (the one with an accent fill, a badge or the largest box) last, with
`scale-in` and a `pulse` once; prices `count-up`; feature lists `rise` by line 40 apart.
Websites: hover lifts a tier (`hover-lift`) when it is a large card, else its shadow deepens (9.31).

### 4.15 Closing and call to action (deck `closing`, CTA sections)

The closing line `T`, the CTA `scale-in` with `overshoot` +400 and an `underline-draw`
under its text +300, contacts `rise` 100 apart. Presentation contacts may be a click (as the
reference template does). The closing page's transition is the deck's `X2`.

### 4.16 Website hero, sections and footer

Section 6 gives the mechanics. Choreography per section kind (`section` field):

- `nav`: fades in at 0 (200); links never stagger. Sticky navs shrink on scroll (6.4).
- `hero`: as a cover (4.2), all at load, 1.6 s budget; the hero picture gets
  `scroll-parallax` (6.3: a ground picture at 0.3 of the scroll, cut-outs at 0.12).
- `features`: on reveal, heading `T`, then items `grid-ripple` 100 apart (`rise`, icons
  `scale-in`).
- `gallery`: 4.11 on reveal; six or more pictures in a row become `h-scroll` (6.7).
- `testimonial`: 4.9 on reveal.
- `pricing`: 4.14 on reveal.
- `team`: 4.10 on reveal.
- `faq`: rows `rise` 60 apart; nothing else.
- `cta`: 4.15 on reveal.
- `contact`: `rise`; a map 4.12.
- `footer`: never animates (v1).

### 4.17 App screens

Section 6.8. A screen's entrance: header at 0 (`rise` 8 px, 280), content blocks 40 apart
(at most 8 staggered, the rest with the last), the primary button `scale-in` last; total
≤ 600 ms. Status bar, tab bar and home indicator never animate. Buttons, cards, rows and
tabs press (`tap-press`) and link to the screen they open (7.13).

### 4.18 Video pacing (`advanceAfter`)

Video, mobile video and story pages are timed; every page gets `advanceAfter`:

1. **A time label on the page wins.** A text matching a time range (`0–4초`, `00:00-00:10`,
   `0:12–0:18`, `4–8 s`, in any digits) gives the page's slot; the page's time is the slot
   minus the incoming transition (so the exported video's timestamps match the labels).
   Labels are checked for consistency across pages (each starts where the previous ended);
   if they disagree, they are ignored and the report says so.
2. Else v1: the end of the sequence plus reading time (250 ms a word, CJK 120 ms a
   character, 2.5 s at least, 8 s at most), rounded to 100 ms.
3. Stories: at most 15 s a page (the platforms' frame limit).
4. The sequence ends within 45 % of the page's time; longer sequences are compressed
   (delays first, then durations to 70 %).
5. The last page holds 1.0 s longer than its time; a video never ends on a transition.
6. Rhythm: consecutive pages' times differ by at least 300 ms unless labelled, so a reel
   does not tick like a metronome (the shorter page is the one with fewer words).
7. Transitions: the family's `X` between pages, `X2` at chapter changes (a page whose
   title style or layout differs from the previous one); a cut (no transition) every third
   page in `photo-cinematic`, `meme` and `neo-brutal` reels.

### 4.19 Story (social story, by the video rules)

A story is a vertical page read in 3–8 s: the hero `S` at 0, the headline `T` at 300, the
rest within 1.6 s, the CTA or sticker (`scale-in`, `wiggle` once) last; then the page's
loop (`L`) for the rest of its time. Multi-page stories use the video rules (4.18) with
the family's transition; a progress row (if the template draws one) `progress-fill`s with
the page's time.

### 4.20 Posts, banners, invitations, cards, announcements, and every design shown on screens

A short intro (2.5 s budget) and then stillness, except at most two subtle loops (7.13; one
until 2026-10-22). One considered entrance sequence, no clicks. The same rules hold for
quote cards, posters, flyers, infographics, photo collages and YouTube thumbnails, with
their own choreography (7.13):

- **Post (square, portrait):** hero `S`, headline `T`, details `rise` 100 apart, the handle
  or footer still.
- **Banner (wide, short):** left to right along its length (or the reading direction): the
  picture `P` with a slow `drift`, the headline `T`, the CTA `scale-in`; 2.0 s.
- **Invitation:** the frame or border first (`draw-on`, from the centre outwards), then the
  ornaments (`S` of the family), the names or title (`T`, `track-in` for formal families),
  the date and place `rise`, the RSVP last. Wedding and gala families may add one `sheen` or
  `fall-loop` petals.
- **Card (greeting, thank-you):** the picture `S`, the greeting `T`; celebratory subjects
  (birthday, award, congratulations, new year) a `confetti` burst at the greeting's end.
- **Announcement:** the news word or date first (`stamp` or `flip-board`), then the headline
  `T`, then details.

### 4.21 Logo reveal

Logo templates (and `logo` elements on covers) reveal in at most 1.5 s, 2.4 s with a
family signature:

1. The mark: an inlined SVG mark `draw-on` (outlines, 700) then its fills `fade` (300);
   a raster or complex mark the family's `S` (`stamp`, `ink-roll`, `plate-register`,
   `neon-on`, `stitch`…).
2. +500: the wordmark (`brand`) `track-in` or `text-rise`, by grapheme only for short Latin,
   Cyrillic or Greek names; a right-to-left wordmark `rise` whole (no segmented effect,
   7.11, and no letter-spacing, which breaks Arabic joining).
3. +300: the descriptor (`subtitle`) `fade`.
4. Optional end: `sheen` once (gold, foil, glass).

Example, `logo-marola-repair-stamp-g7037` (surf-retro, flat-vector; a stamp-like round mark
over "marola", "Reparação de pranchas"): 0 the mark (`asset:w2-surf-g7037.svg`) `stamp`
(rotation −8° to its own, lands at 120 ms, ink spread 300); 450 "marola" `text-rise` by
grapheme (6 graphemes × 40, 600); 950 "Reparação de pranchas" `fade` 400. Ends at 1350.

### 4.22 Picture page (deck `picture`)

The picture is the page: `S` at `scene` length, or `ken-burns` with `focus-in`; its caption
by `sweep-follow`; title after. In video the picture's `ken-burns` spans the page's time.

### 4.23 Two-content page

The picture side `P` at 0, the text side `T` +300 (v1 order), each side's parts in reading
order; nothing on click unless the text side is a list.

### 4.24 Meme and joke formats

Detected by the template's tags, its page name or its layout (the planned meme templates
carry the format in their tags: `tier list`, `alignment chart`…). All in the `meme` family
unless the template's style says otherwise.

| Format                               | Choreography                                                                                                                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two-panel comparison ("this / that") | Top or left panel with its caption at 0 (`P`, caption `caption-slam`), hold 900, the second panel `crash-zoom`-in or a hard cut with `shake`, its caption slams +200. Presentations: the second panel on click    |
| Tier list                            | Row labels (S, A, B, C, D) `block-slam` from the left, 80 apart; then the items `tier-drop` into their rows from the best row down, 140 apart; the last item in the worst row lands with a `shake` and a `wiggle` |
| Alignment chart                      | The 3 × 3 grid `draw-on`; axis labels `rise`; cells `grid-ripple` from the centre ("true neutral" first), captions `typewriter`                                                                                   |
| Starter pack                         | Title `caption-slam`; items `drop` (cut-outs) one by one in reading order with a seeded tilt, 160 apart; each label `typewriter` after its item                                                                   |
| Iceberg                              | The page is tall: the camera `descend`s level by level (stops 900 at each band), each level's items `rise` as the camera arrives; the deepest level's text `glitch-in`                                            |
| Galaxy brain                         | Panels top to bottom one per beat (click in presentations, 900 apart elsewhere); each brain picture `glow-up` one level brighter than the last, the final one with `fireworks`-like sparkles (`glitter`)          |
| Bingo                                | Grid `draw-on`, cells `grid-ripple`; on clicks (presentations) or after the grid (video), seeded cells get a `stamp` dauber mark; "BINGO" `caption-slam` when a line completes                                    |
| Joke flowchart or Venn               | Boxes in flow order `scale-in`, arrows `annotate` (arrow) between them as the flow reaches them; Venn circles `iris` one by one, the overlap's label last with `wiggle`                                           |
| Fake chat                            | Bubbles `chat-pop` in order with typing dots before each (700 seeded), sides from geometry; timestamps `fade`; the punchline bubble gets `shake`                                                                  |
| Fake error dialog                    | The window `popup-slam` with a shake, its icon `blink` twice, the buttons `rise`; a second dialog may slam on top 600 later (cascading dialogs, offset 24 px)                                                     |
| Fake headline                        | The masthead `fade`, the headline `newsflash` transition in decks or `caption-slam` on the page, the photo `halftone-develop`, the subhead `typewriter`                                                           |
| Fake receipt                         | The receipt feeds out of the top edge on twos (`fly-down` steps), lines `typewriter` 80 apart, the total `odometer`, a `stamp` ("PAID", "NOPE") at the end                                                        |
| Joke award                           | The frame `draw-on` from the centre, the award title `wordart-bounce` or `track-in` + `sheen` by family, the name `text-pop`, the seal `stamp`, `confetti`                                                        |

---

## 5. Camera and continuity

### 5.1 Page camera

`Page.camera` moves the whole page as one camera; elements move by their depth.

- `push-in` (1.00 → 1.05) and `pull-out` (1.06 → 1.00) over the page's time in video and
  stories, over the automatic sequence plus 4 s in presentations (then the camera rests;
  a speaker's slide must be still while they talk).
- `drift`: a slow slide (1 % of the page width at depth ±1 over the page's time), sideways or upwards
  (seeded; along the reading direction), with parallax by depth.
  Built (`effects/drift.ts`): the page plane (depth 0) is the focal plane and stays still,
  so text never moves; an element moves `amount × page width × depth` (amount 0.01: a
  ground at −1 travels 1 %, a cut-out at +0.4 0.4 % the other way, 1.4 % apart) against
  the camera's direction, eased `glide`, from the page's start: for the camera's
  `duration`, else the page's `advanceAfter`, else the automatic sequence plus 4 s; then
  it rests where it ended. `direction` (`right`, `left`, `up`, `down`) defaults to right
  or up, chosen from `fnv1a(seed + ':' + pageId + ':camera')` (right-to-left reading
  direction: not yet). The camera adds to the elements' own effects (an entrance on a
  moving element is not cut short). Far pictures pan inside their own frame (5.2).
  `push-in`, `pull-out` and `depth-parallax` are built (9.7); auto-animate puts
  `depth-parallax` on the layered scenes of decks and videos (7.14).
- `descend`: a tall page is travelled top to bottom in bands (memes, long infographics in
  video).
- In presentations the camera is used on title, section, picture and closing pages only;
  in websites never (scroll is the camera, 6.3).
- The camera's origin is the page's focus: the hero's focus point (a cut-out's centre, a
  picture's `cropX/cropY` focus, else its centre of mass by luminance contrast, computed
  once at template build time and stored with the image library record).
- Text stays legible: the camera's total scale change is at most 6 %, and text on a far
  layer is not allowed (text depth is 0 unless it is part of a picture).

### 5.2 Depth

`CanvasElement.depth` (−1 far … 1 near; `null` fixed). Inferred when absent:

| Element                                                                                             | Depth                                  |
| --------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Ground picture, full-bleed picture, `deco: ground` picture                                          | −1                                     |
| Large picture (15 % of the page or more), not a cut-out                                             | −0.5                                   |
| Cards, panels, text, rules, charts, tables, icons, logos                                            | 0                                      |
| Ornaments (`deco: ornament`, `accent` shapes off the content)                                       | ±0.2 (seeded sign; corners +, edges −) |
| Cut-out picture (its manifest says `method: "cutout"`, or a transparent picture placed on the page) | +0.4                                   |
| A cut-out over its own ground picture (same `derivedFrom`)                                          | ground −0.6, cut-out +0.5 (2.5D)       |
| Textures, page furniture (footers, page numbers), masters                                           | `null` (fixed)                         |

The **2.5D photo** (TODO.md, third batch; moved forward because parallax is in batch 1): when a
template has the cut-out and its source picture (the cut-out pipeline keeps both,
`derivedFrom`), the cut-out sits exactly over the subject; the camera moves them apart by
depth, so the subject floats above its own background. The background layer is scaled
1.04 so its edges never show; the hole the subject leaves behind never shows because the
cut-out moves at most 1.2 % of the page width relative to its ground.

**Frames stay full** (built, `depth.ts` `cover`): a picture behind the page plane (depth
< 0, not rotated) that the camera or scroll moves by (x, y) is scaled by
`1 + 2 · max(|x| / width, |y| / height)` about its centre and clipped to its own box, so
it pans inside its frame: no edge shows and nothing spills onto its neighbours. Inferred
depths (`depthOf`): pictures that span the page's width or height edge to edge, and
`deco: ground` pictures, are −1; other pictures of 15 % of the page or more −0.5;
ornaments ±0.2 (corners +, edges −, else seeded); footers, page numbers, textures and
masters `null`; everything else, solid grounds and bands included, 0. Cut-outs need the
image library (`method: "cutout"`), which the editor does not read: auto-animate
writes their `depth` (7.2, step 8).

### 5.3 Transitions that carry continuity

- **Morph** (exists): use where one object really travels (v1 AUTHORING taste).
- **Same picture, adjacent pages:** when consecutive pages show the same asset (the same
  `src`), auto-animate writes `morph` (the picture moves and resizes; everything else
  fades). The reference: a deck whose cover photo becomes the next page's side picture.
- **Parallax push:** every page's layers travel by depth during a `push`; with cut-outs on
  either page this is the default transition in photo, cut-out and landscape families.
- **Zoom-through:** when the old page has a picture (or a shaped picture, a window, a map
  pin) whose subject the next page is about (same asset as the next page's ground; or the
  next page's title repeats the picture's caption), the camera zooms into it and the next
  page appears inside. At most once per deck section.
- **Match cut** (video): consecutive pages with a shape of the same kind and colour at
  nearly the same place (a circle frame, a band) get a hard cut instead of a transition;
  the shared shape makes the cut read as continuity.

### 5.4 PowerPoint

- Page cameras: written only as the layers' motion paths when the slide has three or fewer
  depth layers (one `path` per layer with distance × depth, timed with the slide);
  otherwise left out (the slide is still). `push-in` is left out (PowerPoint's grow on
  many shapes looks like a bug). Built (`cameraAnimated` in pptx-artboard): the paths
  start with the slide, before its entrances, as the live camera does; an element that
  touches the slide's edge stays still (PowerPoint cannot keep its edge out of view);
  anything left out puts `drift` in the export notice. Saving onto an opened `.pptx`
  rewrites the timing when the camera or a depth changes.
- Parallax push: `push`. Zoom-through: `p14:flythrough` (zoom fallback). Match cuts: none.

### 5.5 When to use click steps

Presentations only (v1): data groups, the second side of a comparison, list builds,
process steps, the reveal of an answer (a quiz page, a galaxy-brain panel, a two-panel
meme's punchline), a timeline's nodes when the presenter tells them one at a time (a page
whose nodes each have a paragraph of body text). Never: titles, pictures, decoration, the
first element of a page, more than three clicks a page.

---

## 6. Website and app motion

### 6.1 Scroll reveal

- An element with an `auto` entrance plays it once when it enters the viewport: the
  observer's root margin is 15 % from the bottom (the element starts when its top passes
  85 % of the viewport height), threshold 0.
- Elements in view at load play in reading order with the hero choreography (4.16): on
  load the whole viewport counts, so an element below the 85 % line but above the fold
  (a hero's buttons) plays with the hero instead of waiting for a scroll (9.24).
- A section reveals as a unit: its items' delays are relative to the section's first
  revealed element and capped at 400 ms each (v1 cap), 1.2 s for the whole section.
  Elements outside every `role: section` element reveal as a unit with the others of their
  screen (a band of the page as tall as 56.25 % of its width, by each element's top), so a
  page without sections still plays its hero in order rather than all at once (2026-10-22
  review; before, each such element was a unit of its own).
- Never re-hide on scrolling back. An element scrolled past before its turn (fast
  scrolling, anchor jumps) appears at once in its final state; nothing plays late.
- At the end of the page every element not revealed yet plays: an element in the
  page's last 15 % of a viewport can never pass 85 % of it.
- Print, the HTML export without JavaScript and reduced motion show everything.

### 6.2 Hover vocabulary

Only on `pointer: fine`; keyboard focus (`:focus-visible`) shows the same state.

| Element                              | Hover                                                                                                                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buttons (`cta`, a shape holding one) | `hover-fill` from the pointer's side; `tap-press` on activation                                                                                                                                 |
| Cards, items with a link             | large cards (a group, both sides ≥ 200 px) `hover-lift`, at most 6 px; other cards the shadow alone (`hover-lift`, `distance` 0; 9.31)                                                          |
| Pictures in cards or galleries       | `hover-zoom` inside the frame                                                                                                                                                                   |
| Nav links                            | the link's nav state (9.30) when it has one; else `hover-underline` on each link's text (a nav group's text children other than its brand; it marks text runs, so never on the group)           |
| Showy families' feature cards        | `hover-tilt` (pop-maximal, vector-3d, digital-neon, interface-ui)                                                                                                                               |
| Family hovers                        | screen-print: the card's plates misregister by 3 px; neon: the glow brightens; stitch: a running stitch draws around the card; kitsch-web: the button text `blink`s and the cursor leaves stars |

All 160 ms in, 240 ms out, `spring-snappy` or `settle`. Hover never moves layout, never
hides content, never starts a sound. Links, nav items and buttons never move on hover;
moving hovers (lift, tilt) are for large cards only and keep a stable hit area, the
element's unmoved box (9.31).

### 6.3 Parallax depths

`scroll-parallax` moves an element against the scroll at `|depth| × strength` of it: over
its band's passage through the viewport (progress 0 when the band enters at the bottom, 1
when it leaves at the top) it travels `|depth| × strength × passage`, where the passage is
the band's height plus a nominal viewport of 0.625 × the page's width (900 px at 1440). The
depths are 5.2's (ground and full-bleed pictures −1, large pictures −0.5, cut-outs +0.4,
ornaments ±0.2; text 0), `strength` is a fraction of the scroll, 0.3 by default: a ground
picture moves at 0.3 of the scroll, a large picture at 0.15, a cut-out at 0.12. One section
can have at most three parallax layers. Touch devices: half the move.

**Clearly visible or not there** (owner, 2026-11-03): a parallax must move at least 12 px
per 100 px of scroll (`PARALLAX_MIN_RATE` 0.12, `animation/parallax-rate.mjs`); a weaker one
is not written. Measured in Chromium at 1440 × 900 on exported pages (2026-11-03), the
picture moved 5, 10, 14, 14 and 14 px per 100 px of scroll at strengths 0.05, 0.1, 0.15,
0.2 and 0.3 on an 800 px hero at depth −1 (from 0.15 on its frame holds it, below), 5 and
8 px on a 390 px picture in a 580 px band (its frame holds it at 8: it can never pass), and
5, 10, 13.5 px on a cut-out (its room in its band holds it at 13.5); 4–6 px read as a
picture that does not move, 12 and more as parallax. On a page laid out by CSS parallax is
off below 640 px of window width (`flow-scroll.ts`), so at 390 px nothing moves. The
validator rejects a weaker parallax and a strength over 1 (`a scroll parallax under 12 px
per 100 px of scroll is rejected, and its strength is a fraction`); the choreographer never
plans one (`a website's planned scroll parallax is always clearly visible`);
`tools/parallax-min.mjs` took them off the templates (a strength written as a percent,
10–18, read as the fraction it meant; the retired `range` dropped): 3,847 of 4,627 went,
780 stayed. Until then the move was `depth × strength × range` (range 120 px) spread over
the whole passage: at most 36 px over about 1,700 px of scroll, 2 px per 100 px, and with
the templates' own depths and strengths (−0.25 × 0.18 × 140) under 0.5 px: exported pages
looked still.

**Limits.** A far picture (an image at a negative depth) pans inside its frame (5.2,
"Frames stay full"; its picture part moves, the box stays: 2.4, Inside the frame), scaled
once for the whole passage just enough to cover its frame at the furthest move, at most
1.3 ×: it travels at most 30 % of its frame's height. Anything else moves its box, never
past its band's edges (its room above and below in its section; outside every section, in
the page). The rate is what remains after these limits.

Built (`effects/scroll-parallax.ts`, `parallax-rate.mjs`, `hooks.ts`, `flow-scroll.ts`): an
element animation `{ effect: 'scroll-parallax', trigger: 'scroll' }`. Screen y grows
downwards, so the move is `y = −(progress − 0.5) × sign(depth) × travel` (a far layer lags
behind the page). In exported HTML, a fine pointer and scroll-driven animations get a
`ViewTimeline` on the band (a page laid out by CSS) or on an unscaled, hidden stand-in for
it (a scaled page); elsewhere one scroll read a frame sets the animations' time (touch: half
the move). Reduced motion: off. The QA scan lists a declared parallax that does not move
(`parallax-static`, quality.md). Acceptance: `an exported website's parallax picture moves
by the expected amount as it scrolls` (`e2e/web/motion.spec.ts`).

PowerPoint: nothing. The parallax adds to the element's own motion (`Step.add`, composite
`add`): an exported site puts its animations back on top (`hooks.top()`) whenever an
entrance starts or is finished, so a picture keeps its parallax while it enters instead of
losing it and snapping to it afterwards (2026-10-22 review). A clip cannot be added: on a
far picture, whose parallax clips it to its frame, a clipping entrance (`wipe`, `iris`)
shows the parallax's clip while it plays.

### 6.4 Marquee and sticky stacking

- **Marquee:** a single-line band that crosses the full width (a `label`, `brand` or
  `caption` row whose box spans 90 % of the page, or a collection of logos in one row with
  five or more items), in the families that suit it (kitsch-web, neo-brutal, pop-maximal,
  digital-neon, livestream memes): the row is repeated to fill twice the width and scrolls
  at 60 px/s, pausing on hover and focus. Text that is a sentence never marquees.
- **Sticky nav:** a nav section sticks, its background gains the card fill and its height
  shrinks 15 % after 80 px of scroll.
- **Sticky stacking:** a collection of three or more full-width cards, each at most 70 % of
  the viewport tall: each sticks at the top (offset 40 px times its index) and the next
  slides over it; the covered card scales to 0.96 and dims 8 %.

### 6.5 Pinned scrollytelling

A section with one large picture (or chart) and three or more text steps beside it, in a
template with the `long-scroll` look or a long page (height ≥ 2.5 × the viewport): the
picture pins while the steps scroll past; each step, when centred, changes the picture's
state: `ken-burns` to a new focus (the step's position mapped onto the picture), a chart
highlight, or a crossfade to the step's own picture if it has one. The section's height is
extended in the export (not in the document) by one viewport per step.

### 6.6 Scroll-scrubbed sequences

A hero with a cut-out and its ground, or a hero whose family signature is a reveal (ink
roll, plate register, stitch), may be scrubbed: the first 60 % of the viewport's scroll
plays the signature (`t = progress × duration`), and scrolling back reverses it. At most
one scrubbed section a page. Reduced motion: final state.

### 6.7 Horizontal scroll and infinite zoom

- A gallery of six or more pictures in a single row wider than the page: the section pins
  and scrolls sideways as the page scrolls down (`h-scroll`).
- `infinite-zoom`: a showpiece for templates that ship nested pictures (each picture holds
  the next at its focus). Built as a loop, not by scroll (9.12): it zooms on through copies
  of the picture (or of a group of nested pictures) for video, story and presentation
  openers. Never chosen automatically: no picture is marked as a nested composition, so
  auto-animate's `infinite-zoom` slot (7.12) plays `ken-burns` on its carrier, and a
  template keeps `infinite-zoom` only on a picture that truly contains itself (decision
  2026-11-03, after its seamless-loop copies read as hard-edged nested rectangles in a
  plain photo). It stays in the Animate panel for the user to choose.

### 6.8 App motion

- Share: every app template animates, quietly (7.6, 7.13; until 2026-10-22 about 30 %).
- Screen entrances: 4.17. Taps: `tap-press` on buttons, cards, rows and tabs, in every
  family. Links between screens wherever a user would tap (7.13). Transitions between linked screens in the
  prototype: `shared-axis` forward and back, `container-transform` when a tapped card
  links to a detail screen, `fade-through` for tab switches; a modal sheet slides up
  (300, `settle`) over a 40 % scrim (not built). How an exported app plays them: 9.12,
  Screen arrivals.
- No loops, no parallax, no signatures beyond the hero's on the onboarding screen.

### 6.9 Website Present

"Present" on a website document shows its exported HTML full screen (TODO.md, owner
request 2026-10-21): the same export (`packages/artboard/src/export/html`) rendered into a
sandboxed full-screen frame from memory (no network; docs/spec/editors.md, Website &
App design › Present), so it scrolls, reveals,
hovers, parallaxes and follows nav links between the site's pages as the exported files
do in a browser; Esc leaves. App documents present as a clickable prototype (a phone frame
centred, the screens linked as in the export); decks and designs keep page-by-page shows.
Video documents present by playing (the same sampler as the video export).

Acceptance: `scroll reveal plays each element once when it enters the viewport`,
`elements scrolled past appear at once`, `hover states also show on keyboard focus`,
`parallax never shows a picture's edge`, `presenting a website shows its exported HTML
full screen and Esc leaves`, `continuous motion on an exported website has a pause
toggle`.

---

## 7. Auto-animate decision rules

Auto-animate v2 extends v1 (`autoAnimate(page, mode, size, index)`, docs/spec/editors.md)
from "which elements, in which order" to "which family, which palette, which
choreography". It stays pure: a document in, a document out, the same output for the same
input.

### 7.1 Inputs

| Input           | From                                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Category        | Template `category` (gallery) or the document kind (`deck`, `site`, `app`, `design`) plus page size for user documents                         |
| Styles          | Template `styles` (first non-profession style first), else the document's `design` record (stylepick)                                          |
| Looks           | Template `looks`                                                                                                                               |
| Tags            | Template `tags` (formats, subjects, seasons: `tier list`, `wedding`, `winter`, `parody`)                                                       |
| Roles           | Element and page roles, `section` kinds, `deco` kinds (template-semantics)                                                                     |
| Geometry        | Boxes, sizes, reading order (v1), bands and columns, symmetry axis (pairs of similar elements mirrored about the page centre), repeated shapes |
| Pictures        | The image library record (`assets/library.json`): `cutout`, `derivedFrom`, `subject`, `palette`, focus point; inlined SVG or raster          |
| Paths           | Shapes with a `path` (routes, connectors, ornament lines), lines, rails                                                                        |
| Text            | Countable numbers (Count up rules), time ranges (4.18), script (splitting, direction), word counts                                             |
| Existing motion | Element animations, page transitions and times already in the template (7.8)                                                                   |

### 7.2 Pipeline

1. **Gate** (7.6): is this template animated, and how much (full, intro, subtle, none)?
2. **Family** (3.1).
3. **Look modifiers** (7.3).
4. **Content type per page** (7.4): which choreography of section 4 applies.
5. **Palette** (7.5): the 3–5 effects the document uses, chosen once.
6. **Plan each page:** v1's units and order, then the choreography assigns palette slots,
   the hero gets `S`, and the variety rules (7.7) adjust.
7. **Budget and limits:** timing (1.3), clicks, loops, performance (1.8); compress or drop
   the lowest-priority effects (loops first, then signatures on non-hero elements).
8. **Write:** element `animation`/`animations`, page `transition`, `advanceAfter`,
   `camera`, element `depth` only where inference would be wrong, and `doc.motion`.
9. **Report:** per template, the family, palette, what PowerPoint will simplify, and any
   rule that fired a fallback; frames at 0, 25, 50, 75 and 100 % of each page's sequence
   for review (the templates review loop already renders such frames).

### 7.3 Look modifiers

| Look                                                   | Effect on the plan                                                                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `full-bleed`                                           | Page camera `push-in` or `drift` on the ground picture (video, title pages)                                          |
| `shaped-pictures`                                      | Pictures reveal through their own mask shape (`iris` generalised to the mask)                                        |
| `oversized-type`, `typographic`                        | Text is the hero: the title takes `S` if the family has a text signature, else `text-rise` by word at `scene` length |
| `editorial-layout`, `modular-grid`                     | Strict reading order and equal staggers; `grid-ripple` for collections                                               |
| `asymmetric`                                           | Staggers follow the visual weight (largest first), not only reading order                                            |
| `central-composition`                                  | Reveals from the centre: `iris`, centre-out ripples                                                                  |
| `split-layout`                                         | The two halves enter from their outer edges towards the split                                                        |
| `diagonal-layout`                                      | Directional effects use the layout's diagonal angle                                                                  |
| `horizon-layout`                                       | Reveals open from the horizon line up and down                                                                       |
| `frame-layout`                                         | The frame draws first (`draw-on` from the centre), the content after                                                 |
| `long-scroll`                                          | Websites: pinned scrollytelling and sticky stacking are allowed (6.4, 6.5)                                           |
| `theatrical`                                           | `curtains` transition on title and closing pages; `spotlight` heroes                                                 |
| `dark-ground`                                          | Light-up effects (`spotlight`, `neon-on`, `glow`) preferred                                                          |
| `still-life`                                           | `light-sweep` or `spotlight` on the subject                                                                          |
| `material-study`                                       | `carve` or `sheen` on material pictures                                                                              |
| `pattern-field`                                        | `pattern-grow` on the pattern                                                                                        |
| `color-block`                                          | `block-slam` for blocks                                                                                              |
| `two-color`                                            | `plate-register` with two plates even outside screen-print                                                           |
| `negative-space`                                       | Longer holds; one element at a time                                                                                  |
| `record-sleeve`                                        | A round picture or disc slides out of its square sleeve (`fly` from behind the square, `glide`, 900)                 |
| `packaging-inspired`                                   | `fold-unfold` on the main panel                                                                                      |
| `landscape-illustration`, `architectural-illustration` | Depth layers by vertical position (lower is nearer) for `drift`                                                      |
| `tactile-illustration`                                 | `stop-motion` modifier on entrances                                                                                  |
| `manuscript-inspired`                                  | `illuminated` choreography for initials and gold                                                                     |
| `textile`                                              | 3.1 rule 3                                                                                                           |
| `printmaking`                                          | 3.1 rule 3                                                                                                           |
| `writable-grid`                                        | Print look: no motion (the category gate already excludes most)                                                      |

### 7.4 Content type detection

Per page, the first rule that matches (page role first, then structure):

1. Meme format by tags or page name (4.24).
2. Page role (`title`, `section`, `stats`, `timeline`, `team`, `comparison`, `quote`,
   `closing`, `agenda`, `picture`, `two-content`, `content`; site and app roles map to 4.16
   and 4.17).
3. Structure without a role: a timeline or route (4.7); a chart as the largest element
   (4.6); three or more stat groups (4.5); a collection with prices (4.14); a collection
   of pictures with names (4.10); three or more similar pictures (4.11); a map (4.12); a
   single cut-out with a price or title (4.13); a quote with an attribution (4.9); two
   columns of matching structure (4.8); a title with a list (4.4); else the cover rule for
   a document's first page and the content rule for the rest.
4. Single-page designs (posts, banners, invitations, cards, announcements, logos): 4.20 and
   4.21, with the structural choreographies above for their parts (a post with a stat group
   counts it up).

### 7.5 The palette

Chosen once per document, recorded in `doc.motion.palette`:

| Slot | What                                      | Chosen from                                                                                        |
| ---- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `S`  | Signature entrance                        | The family's entrance (member variant)                                                             |
| `T`  | Title and text effect                     | The family's fits: `text-rise`, `text-blur`, `text-pop`, `track-in`, `chalk-write`, `brush-write`… |
| `P`  | Secondary picture effect                  | The family's fits: `iris`, `focus-in`, `ken-burns`, `drop`, `scale-in`…                            |
| `X`  | Primary transition                        | The family's transition                                                                            |
| `X2` | Section and closing transition (optional) | A second transition from the family's fits, or `X` with the opposite direction                     |
| `L`  | Loop (optional)                           | The family's loop, by category gate                                                                |

Consistency: every page draws from the palette; generic effects outside it (`rise`,
`fade`, `count-up`, `draw-on`, `route-draw`, `chart-grow`) are always allowed because they
carry structure, not personality. A deck therefore has 3–5 personality effects.

### 7.6 Category gates and shares

The gate is deterministic: `h = fnv1a(templateId + ':motion') mod 1000`.

| Category                                                                                                                                                        | Animated                                         | Level                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| presentation                                                                                                                                                    | all                                              | Full: transitions on every page, entrances with the page, click steps for builds (v1); loops only on title, section, closing pages                                            |
| website                                                                                                                                                         | `h < 600` (about 60 %)                           | Full web motion: scroll reveal, hover, parallax, and the showy effects (6.4–6.7) where content fits. The other 40 %: hover states on links and buttons only (open question 1) |
| mobile-app                                                                                                                                                      | all (7.13; about 30 % until 2026-10-22)          | Material app motion: screen transitions, short entrances, presses, links between screens; no loops or signatures beyond the first screen                                      |
| video, mobile-video, social-story                                                                                                                               | all                                              | Full, timed, loops allowed                                                                                                                                                    |
| social-post, banner, invitation, card, announcement, quote, poster, flyer, infographic, photo-collage, youtube-thumbnail                                        | all (7.13; posts and the like about 80 % before) | Intro (4.20, 7.13): one entrance sequence, at most two subtle loops, no clicks                                                                                                |
| logo                                                                                                                                                            | all (7.13; about 80 % before)                    | Reveal (4.21)                                                                                                                                                                 |
| print and document categories: resume, business-card, letterhead, doc, worksheet, planner, calendar, newsletter, brochure, menu, certificate, email, whiteboard | none                                             | Still: transitions and times removed; static exports only (7.13)                                                                                                              |

Every document has an animation switch (never, follow the system's reduced-motion setting,
always), so a share gate no longer protects anyone from motion: every design that can
usefully move on a screen moves (owner, 2026-10-22; 7.13). Only websites keep the gate.

**Parallax share:** at least a third of the animated templates with pictures (a picture
role covering 25 % of a page or more) in each category get parallax (owner, 2026-10-21; B
package rule): all templates with cut-outs first, then templates whose family lists
parallax among its fits (photo, landscape, paper, toy, cartographic, atmosphere) by
ascending `h`, until the share is reached; the build step counts and fails below 34 %
(`at least a third of picture templates use parallax in each animated category`).

**Showy share for websites:** among animated websites, pinned scrollytelling, sticky
stacking, horizontal galleries and scrubbed heroes go to those whose content fits
(6.4–6.7), at most one showpiece per page.

### 7.7 Variety rules

- **No two adjacent pages alike:** a page's fingerprint (its transition, its hero's
  effect, its choreography, its stagger direction) differs from the previous page's in at
  least two of the four; the planner varies the stagger direction and the hero effect
  (between `S` and `P`) first, the transition (between `X` and `X2`) second.
- **Signature fatigue:** `S` on the cover, section and closing pages and on at most every
  other content page; the other content pages use `P` for their hero.
- **Directions:** a deck keeps one push direction (forward); variety comes from the
  transition type, never from random directions.
- **Loops:** one kind of loop per document, at most three loops a page.
- **Same template family, different templates:** the seed makes two templates of one family
  differ in origins, directions, flutter and tilt, never in the family's signature itself.
- **Choice by hash:** every choice between equals (which of two fits, a direction, an
  origin) is `fnv1a(templateId + ':' + pageId + ':' + slot) mod n`; no randomness at run
  time.

### 7.8 Existing motion

- A template whose elements already have animations is skipped (v1): its motion is
  hand-made.
- **Placeholder transitions:** a template in which every page has the same transition and
  duration (for example the uniform `fade 550` many deliveries carry) has not been
  choreographed; v2 replaces those transitions with the palette's. Varied hand-set
  transitions are kept (open question 2).
- A page's own `advanceAfter` is kept unless a time label disagrees with it (4.18).
- In user documents, anything in `custom` (`'animation'`, `'transition'`) is kept.

### 7.9 Tool and review

`packages/templates/tools/auto-animate.mjs` (v1) gains `--family <id>` (report only the
family's templates), `--v2` until v2 replaces v1, and `--frames` (renders the five frames
per page into the review folder). The validator checks the new fields (1.9), the gates and
shares (7.6), the per-page limits (1.3) and that every effect id exists.

Acceptance (`packages/artboard` animation and `packages/templates` tests): `auto-animate picks the
family of the first non-profession style`, `auto-animate gives a deck a palette of three
to five personality effects`, `no two adjacent pages share a fingerprint`, `the signature
is used only on hero elements`, `the gate gives the same answer for the same template id`,
`about 60 % of websites are animated, and every app, post and logo (7.13)`, `a time label sets
the page's time`, `placeholder transitions are replaced and hand-set ones kept`,
`auto-animate output is identical on two runs`.

### 7.10 Auto-animate v2 as built (2026-10-21)

7.1 to 7.9 made implementable. Where this section and the sections above differ, this one
says what the code does and why.

**Where.** `packages/artboard/src/animation/`:

| File                       | What                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `data/families.json`       | The 64 families (3.3 to 3.13): their slots, members and member variants; the stylepick taxonomy defaults (3.2); the humour tags (3.1, rule 5); the eleven groups of section 3                                |
| `data/motion-effects.json` | Every effect id of section 2 as v2 sees it: kind, default duration, and its live fallback (its PowerPoint column); transitions under `t:<id>`                                                                |
| `families.ts`              | `familyOf(template, categoryOf)` (3.1), `styleFamily`, `familySlots` (member variant and professional tier on top)                                                                                           |
| `choreograph.ts`           | `choreograph(template, options)`: the plan; `applyPlan(doc, plan)`; `existingMotion` (7.8); `resolveEffect` (fallbacks); `levelOf` and `gateHash` (7.6); `timeLabel` (4.18)                                  |
| `auto.ts`                  | v1, unchanged in what it writes; an optional `notes` map tells v2 what each animated element is in its unit (`block`, `part`: rail, node, label, card, deco, figure, caption, mark; `large`; `node`; `flat`) |

The template tool (`packages/templates/tools/auto-animate.mjs --v2`, its core in
`auto-animate-core.mjs`, the run and report in `auto-animate-v2.mjs`) and the tests read
the same functions. v1 stays for the editor's Animate panel until v2 replaces it there.

**Inputs and output.** `choreograph(t, { categoryOf, registered?, cutout?, parallax?, level? })`
takes the template (id, category, styles, looks, tags, pages, `motion`), each style's
taxonomy category (stylepick `styles.json`), whether a picture is a cut-out (the picture
library's `cutout`), and whether the template is in its category's parallax set. It
returns the plan: the level, the family, the palette, `doc.motion`
(`{ family, palette, version: 2 }`, the palette being the slots the pages use), and per
page each element's effects (the first is `animation`, a loop, hover or scroll effect
goes in `animations`, so an element with only a hover has no `animation`: `splitEffects`;
files that have one there still read, as every reader takes both), the elements whose earlier auto-made effects come off, the
transition (`undefined` keeps the page's own, `null` takes it away), the camera, the
time and the depths it writes; and a report (intended ids, written ids, fallbacks,
notes). Same input, same plan: every choice between equals hashes the template's id.

**Gate (7.6).**

| Category                                                | `gateHash(id) = fnv1a(id + ':motion') mod 1000` | Level                                                |
| ------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------- |
| presentation, video, mobile-video, social-story         | any                                             | `full`                                               |
| website                                                 | `< 600` / else                                  | `full` / `hover` (hover states only, 9.5 decision 1) |
| mobile-app                                              | any (7.13; `< 300` before)                      | `subtle`                                             |
| the intro categories (7.13)                             | any (7.13; `< 800` before)                      | `intro`                                              |
| logo                                                    | any (7.13; `< 800` before)                      | `reveal`                                             |
| every other category; any template with `writable-grid` | –                                               | `none` (print-first: the plan is skipped)            |

A template that auto-animate animated before and that the gate now leaves out gets its
auto-made effects, transitions and times taken off (v1's own draw differed from the
gate); hand-made motion is never touched.

**Family (3.1).** The first style that is not `prof-*`: its entry in a family's
`members`, else its taxonomy category's default; tags `meme`, `tier list`, `alignment
chart`, `starter pack`, `iceberg`, `galaxy brain`, `bingo` choose `meme`, and `parody`,
`90s`, `retro web`, `under construction`, `web1`, `geocities` choose `kitsch-web`; the
`printmaking` look moves a non-print family to the template's print style's family
(else `relief-print`), the `textile` look to `weave-knit` (tags with knit, weave,
carpet, rug, kilim, basket, bead) or `stitch-textile`. Only profession styles: the
`professional` family, `warm` tier for food-drink, creative-services,
retail-fashion-beauty, leisure-travel-events and education-culture-media, `luxury` for
prof-luxury, prof-fragrance and prof-jewelry, else `calm`. A second style in another
family is recorded as `secondary` (rule 4; not used on pages yet). Every one of the
1,103 style ids resolves (`every style resolves to one motion family`); 3.3 to 3.13 list
which members are explicit.

**Slots.** Each family (and member variant) names:

| Slot                                             | Use                                                                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `S`                                              | The page hero's signature entrance; `cutoutS` for a cut-out hero, `svgS` for an SVG hero, `appS` for an app's first screen                                |
| `title`                                          | A title signature (chalk, ink wash, neon, Art Deco, hand-lettering): the title takes it on signature pages and the hero picture takes `P`                 |
| `T`                                              | Text effects (titles, web headings); one is picked by hash, skipping `never`                                                                              |
| `P`                                              | Picture effects for non-hero pictures and for heroes on pages without the signature; one picked by hash                                                   |
| `card`                                           | Cards, items and groups (default `rise`)                                                                                                                  |
| `X`, `X2`                                        | Transitions: `X` between pages, `X2` into section and closing pages; `cut` is no transition                                                               |
| `L`                                              | The document's one loop kind                                                                                                                              |
| `camera`                                         | The page camera move (`drift`, `push-in`, `pull-out`)                                                                                                     |
| `easing`                                         | An easing for personality entrances (`on-twos` for stop-motion families, `on-threes` for pixel and kitsch)                                                |
| `count`                                          | `odometer` or `flip-board` instead of `count-up`                                                                                                          |
| `accent`                                         | The deck's one accent: a `stamp` on the closing page's short label                                                                                        |
| `stagger`                                        | A minimum delay between units (Swiss 80, comics 300, picture books 400, quiet 150)                                                                        |
| `never`                                          | Effects the family never uses (filters `T` and `P`, the look modifiers, round-picture irises)                                                             |
| `parallax`, `cuts`, `web-transition`, `lookSwap` | Lists parallax among its fits (7.6); reels cut every third page (4.18); websites keep page transitions (9.5, decision 5); looks may replace its signature |

Humour families: the WordArt bounce (`kitsch-web`) and the caption slam (`meme`) are
their `T`, so the hero picture keeps `S` (8.4, 8.10).

**Look modifiers (7.3) as built.** A look changes the signature only of families whose
signature is a generic reveal (`lookSwap`: photo-editorial, photo-aerial,
photo-cinematic, natural-history, vector-flat, vector-3d, interface-ui, professional);
material and assembly signatures stay.

| Look                                                   | Change                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------- |
| `theatrical`                                           | `S` spotlight; `curtains` into the cover and the closing page |
| `dark-ground`                                          | `S` spotlight                                                 |
| `still-life`                                           | `S` light-sweep                                               |
| `material-study`                                       | `S` carve                                                     |
| `pattern-field`                                        | `S` pattern-grow                                              |
| `two-color`                                            | `S` plate-register with two plates                            |
| `packaging-inspired`, `record-sleeve`                  | `S` fold-unfold                                               |
| `central-composition`                                  | `P` iris                                                      |
| `color-block`                                          | `card` block-slam                                             |
| `tactile-illustration`                                 | `easing` on-twos                                              |
| `oversized-type`, `typographic`                        | a title signature `text-rise` by word, 1200, when none        |
| `full-bleed`                                           | `camera` push-in                                              |
| `negative-space`                                       | staggers × 1.3                                                |
| `landscape-illustration`, `architectural-illustration` | the template joins the parallax candidates                    |
| `writable-grid`                                        | no motion                                                     |

A picture with a mask or a round frame reveals by `iris` wherever it is (the
`shaped-pictures` rule, per element) unless the family never irises (the humour
families). Not built: `split-layout`, `diagonal-layout`, `horizon-layout`, `asymmetric`
directions, `frame-layout` (borders stay still, v1), `long-scroll` showpieces (batch 3),
`manuscript-inspired`.

**Content per page (7.4).** Decks and videos: the page role (`title` or a first page
without one is the cover; `section`, `closing`, `content`, `two-content`, `comparison`,
`picture`, `quote`, `stats`, `agenda`, `team`, `timeline`), the last page of three or
more is the closing page, and a content page with a timeline or route is a timeline
page. Websites, apps, logos and the intro categories are one kind each. A `meme` template
tagged `tier list` is a tier list (4.24; the other formats play the family's generic plan).

**The plan of a page.** v1 plans the page without its old effects (units, reading
order, clicks, timelines, recurring headers and every never-animated element as in v1);
v2 keeps its order, its clicks and its delays and decides each effect:

| What (v1's unit and part, the element)                                                                                | Effect                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| The hero picture (largest of 15 % of the page or more; websites: of a viewport, in the hero band) on a signature page | `S` (`cutoutS`, `svgS` where they apply); a material signature on a cover, section, closing or picture page plays at `scene` (1800)                |
| The hero picture on other pages                                                                                       | `P` (iris when shaped)                                                                                                                             |
| A ground hero (deco `ground`, or 85 % of the page)                                                                    | `fade` (900 on the first page, else 1400) and the page camera (4.2)                                                                                |
| The title as hero, or a title                                                                                         | `title` on signature pages of title-signature families, else `T`                                                                                   |
| A chart as hero, or a chart                                                                                           | `chart-grow`                                                                                                                                       |
| A timeline's rail                                                                                                     | `route-draw` from the reading start (horizontal), `wipe` from the top (vertical), 1200                                                             |
| A timeline's node / label                                                                                             | shapes `squash-pop` (else the family's card), pictures `iris`, text `rise`; labels `rise`                                                          |
| A figure v1 counts up                                                                                                 | `count-up` (or the family's `count`), 1600 when it is a large figure                                                                               |
| `quote`                                                                                                               | `text-blur` in families whose `T` lists it, else `text-rise`, 900                                                                                  |
| `cta`                                                                                                                 | `scale-in`, easing `overshoot`, 500                                                                                                                |
| Website headings outside cards                                                                                        | `T`, 700                                                                                                                                           |
| Other text (subtitle, body, eyebrow, label, date…)                                                                    | `rise` with v1's duration; `brand`, `nav` fade                                                                                                     |
| Rules (lines; shapes at most 12 px thick and six times longer)                                                        | `draw-on` from the page's side                                                                                                                     |
| Other pictures, a picture's frame                                                                                     | `P` (800 when under 15 % of the page), iris when shaped                                                                                            |
| Cards, their decoration, items, groups                                                                                | `card`                                                                                                                                             |
| Icons; logos, QR codes; tables                                                                                        | `scale-in` 400; `fade`; `fade`                                                                                                                     |
| App screens (`subtle`)                                                                                                | `rise` 8 px 280; the first screen's largest picture `appS` or `S` 450; `cta` `scale-in` 300; count-up 600; rules `draw-on` 240                     |
| Logos (`reveal`)                                                                                                      | the mark: SVG and shapes `draw-on` 700, a raster mark `S` 900; the wordmark `track-in` (when `T` lists it) or `text-rise` 700; the rest `fade` 400 |

Every page: elements in a website's `footer` band never animate; the first unit after a
picture hero waits for a third of the hero's duration (900 at most); directional
effects alternate sides page by page from the reading start (8.1); signature pages are
the cover, section, closing and picture pages, every web page, intro and logo, and every
other content page (signature fatigue, 7.7).

**Routes (4.7).** A connector, ornament line or role-less shape drawn as a `path` across
40 % of the page or more, with three or more nodes (shapes, pictures, cards whose centres
lie within 6 % of the page of it; nodes within 3 % of the route's length are one node):
the route `route-draw`s 300 after the title starts, at 600 px/s (1200 to 2600); each node
starts when the head reaches it, its labels (text nearest it, within 13 % of the page)
100 later (`rise` 320); an ornament line near the route's end `draw-on`s 500 when the head
arrives. Routes are the one decoration that moves: they are content structure, as v1's
rails are.

**Tier lists (4.24, 8.10).** The top text `T` at 0; the `item` rows, top to bottom,
`block-slam` from 300, 80 apart; the pictures in the rows `tier-drop` from 800, 140
apart, best row first; the bottom text `T` at 2200 or after the last drop; the last
item of the worst row takes the loop. Budget 3000.

**Budgets (1.3).** The automatic sequence is fitted (delays scaled down to 40 ms at
least, then durations to 70 % at most): presentations and videos 3000, 3600 on a cover,
section, closing or picture page with a 1800 signature, 4000 with a timeline or route;
intro 2500; logos 1500, 2400 with a signature; apps 600 (blocks 40 apart, at most eight
staggered, durations cut to end by 600); websites none (each element plays as it is
scrolled to).

**Transitions.**

| Where                                                                         | Transition                                                                                      |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Decks and videos, first page                                                  | `fade` 900 (from black)                                                                         |
| The same picture as the page before (largest picture's `src`)                 | `morph` 900                                                                                     |
| Reels of families with `cuts` (cinematic, neo-brutal, meme), every third page | none (a cut)                                                                                    |
| `theatrical` look, cover and closing                                          | `curtains`                                                                                      |
| Section and closing pages                                                     | `X2`; `parallax-push` when the template is in the parallax set and `X2` is a plain push or fade |
| Other pages                                                                   | `X`; `parallax-push` when the template has cut-outs and the family lists parallax               |
| Apps (`subtle`)                                                               | `fade` 300 into the first screen, `shared-axis` 300 after                                       |
| Websites                                                                      | none, except `kitsch-web` (`X` from the second page)                                            |
| Intro, logo                                                                   | none                                                                                            |

Variety (7.7): adjacent deck pages must differ in two of transition, hero effect,
content and side; a page that does not swaps its transition between `X` and `X2`.

**Camera, depth and the parallax share.** Decks (cover, section, picture and closing
pages), videos, stories and the intro categories get the page camera when the page has
a ground hero (`camera` or `push-in`) or, in the parallax set, a picture of a quarter
of the page, a ground or a cut-out (`camera` or `drift`); cut-outs get `depth` 0.4.
Websites in the parallax set get `scroll-parallax` (trigger `scroll`) on the two largest
pictures of each band of 15 % of a viewport or more that it moves clearly (6.3, at least
12 px per 100 px of scroll; never nav or footer). Apps and logos
never. The parallax set (`parallaxSet`, the tool draws it over every template, so a
`--family` run gets the same set): per category, among the `full` and `intro` templates
with a picture of a quarter of a page (websites: of a viewport), every template with
cut-outs, then the families with `parallax`, then the rest, each by ascending gate hash,
until 34 % intend parallax (a camera, scroll parallax or a parallax push; a parallax push
plays as a push until it is built). The dry-run report prints the share intended and
written now per category.

**Loops.** The family's `L`, on: video, mobile-video and story pages; deck cover,
section and closing pages; animated websites; intro pages. Targets: `ken-burns`,
`deep-fry` the hero picture; `float` up to three cut-outs (one in intros); `wiggle`
the first CTA; `neon-hum`, `glitter`, `rainbow-cycle` the title; `blink` a short label,
eyebrow, caption, CTA or stat of six characters or fewer; `line-boil` the first SVG
picture; the tier list's last item. Overlay loops (`fall-loop`, `twinkle`, `gate-weave`,
`confetti`) and loops with no carrier are reported, not written. A loop not built plays
its fallback (`rotate-loop` and `hourglass` spin, `heartbeat` pulse) or nothing.

**Hover (websites).** `cta` → `hover-fill`, `nav` → `hover-underline`, `item` →
`hover-lift` (a large card; others the shadow alone, `distance` 0, 9.31), with trigger
`hover`; none is built yet, so nothing is written.

**Times (4.18).** Video, mobile-video and story pages: when every page has a time label
(`0–4초`, `00:00-00:10`, `4–8 s`: a clock range or a range with a unit; years never
match) and the labels follow each other, the page's time is its slot minus its incoming
transition; labels that do not follow each other are ignored and reported. Else the end
of the sequence plus the reading time (250 ms a word, 120 ms a CJK character, 2.5 to 8 s),
rounded to 100; stories at most 15 s; neighbours at least 300 apart (the page with more
words gets 300 more); the sequence is fitted into 45 % of the time; the last page holds
1000 more. A page's own time stays unless a label disagrees.

**Existing motion (7.8) and re-runs.**

| The template has                                                      | v2                                                                                                                                                   |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Element animations exactly as v1 plans them for the page without them | v1's work: replanned; v1's transitions and times are replaced                                                                                        |
| `motion.version` 2                                                    | v2's work: replanned (a `--family` re-run as effects land)                                                                                           |
| Any other element animations                                          | hand-made: skipped                                                                                                                                   |
| The same transition and duration on every page                        | placeholders: replaced                                                                                                                               |
| Varied transitions                                                    | hand-set: kept, except on a v2 re-run those v2 itself could have written (the family's transitions, as intended or as fallback, with v2's durations) |
| Its own page times                                                    | kept (v1's are replaced; v2 keeps the times it wrote)                                                                                                |

On the 7,214 templates (2026-10-21), the v1 check matches all 3,021 templates the first
bulk run animated and none of the 27 hand-made ones. Writing a plan and planning again
writes the same file (`auto-animate output is identical on two runs`).

**Fallbacks (9.3).** An effect is built when the registry has it: an element effect in
`EFFECTS` (`effects/index.ts`), a transition in `TRANSITIONS` (`effects/transitions.ts`),
`morph` or `random`, a camera move as a camera-kind effect; looked up when the plan is
made, so the same command writes more as effects land. An effect not built plays its
`data/motion-effects.json` fallback, following the chain to a built one: the PowerPoint
column of section 2, with parameters where the fallback has them (`scale-in` zooms from
0.92, a material reveal wipes from its side, an axis effect flies from the reading start).
Deliberate differences from the PowerPoint column: `odometer` falls back to `count-up`
(both export as a fade), `window-drag` to `fly-right` (a path needs a path),
`push-in`, `pull-out` and `depth-parallax` to `drift` (the built camera), loops without a
repeating PowerPoint emphasis to nothing. A built effect gets only the parameters it
declares. Planned "as if every effect existed" (`everyEffect`), the plan is what will be
written once the catalogue is built: the golden storyboard plans and the report's
"later" column use it.

**Tool.**

```bash
node tools/auto-animate.mjs --v2 <id…>                      # these templates
node tools/auto-animate.mjs --v2 --all                      # every template (the gates decide)
node tools/auto-animate.mjs --v2 --family relief-print      # one family, as its effects land
node tools/auto-animate.mjs --v2 --category website,banner  # categories
node tools/auto-animate.mjs --v2 --all --dry-run --report ../tmp/auto-animate/auto-animate-v2.md
```

It edits `animation`, `animations`, `depth`, page `transition`, `advanceAfter` and
`camera`, and the top-level `motion`, in the file's own formatting, validates each
template it changes and leaves invalid ones as they were. `--exclude <list.json>` leaves
templates out. The report (`--report <file>`, kept outside the repository) lists per
category and family the templates animated, the parallax share, the effects written now
and chosen later, and the fallbacks in use.

**Not yet.** The secondary family's lent signature (3.1, rule 4); sweep-follow (captions
on the reveal edge; they follow v1's order); `sync` of a figure with its bar; zoom-through
and match cuts; the showy website pieces (6.4–6.7, batch 3); the meme formats other than
the tier list; ornament assemblies (`fan-reveal` over a fan of shapes, nested ellipses):
v1 keeps accents and borders still, so 8.9's fan waits for a rule that groups them; the
review frames (`--frames`).

Acceptance (`packages/artboard/src/animation/families.test.ts`, `choreograph.test.ts`,
`packages/templates/src/auto-animate-v2.test.ts`): `there are 64 motion families in the
eleven groups of section 3`, `every style resolves to one motion family`, `every effect a
family names is in the catalogue, and plays now or falls back to one that does`,
`auto-animate picks the family of the first non-profession style`, `the humour families
come from their own styles or tags; looks pick print and textile families`, `the gate
gives the same answer for the same template id`, `about 60 % of websites are animated,
and every app, post and logo (7.13)`, `an effect not registered yet plays as its PowerPoint
column's effect`, `the choreographer looks the registry up at run time`, `auto-animate
gives a deck a palette of three to five personality effects`, `the signature is used
only on hero elements`, `no two adjacent pages share a fingerprint`, `auto-animate v2
never animates backgrounds, footers or ornaments`, `a time label sets the page's time`,
`placeholder transitions are replaced and hand-set ones kept`, `auto-animate v2 skips
hand-made animations and replans v1's`, `auto-animate output is identical on two runs`,
the ten storyboards (8.1–8.10, golden plans), `the v2 writer edits motion fields in
place, validates, and writes the same twice`, `at least a third of picture templates use
parallax in each animated category`.

### 7.11 Auto-animate v3: choreography by page, voices, variety (2026-10-22)

**Why.** The owner looked at templates v2 animated and found them all mediocre
(`presentation-harvest-reading-room-g12138`: rise ×27, text-rise ×8, wipe ×6, draw-on ×4;
`presentation-local1000-elbtor-hafen-quartalsbericht-g20649`, ink wash: rise ×92, fade ×21,
draw-on ×18 and not one ink bleed). What went wrong: `rise` carried most elements; the
family's signature appeared on one hero a page (7.7's signature fatigue); every page of a
deck moved alike; nothing surprised. The hand-made reference he likes,
`presentation-tidal-marsh-restoration-report-g2262`, uses few effects but lets the content
lead: a tide line that wipes across every slide at the same height with its label
following, a cross-section revealed left to right with its zone labels appearing along it,
stats and list items stepping in one click each, bars growing row by row, and a different
transition on each slide.

v3 keeps v2's machinery (gates 7.6, families 3.1, v1's units, order and clicks, routes, tier
lists, budgets, the parallax share, camera and depth, video times, the writer) and replaces
how effects are chosen. Where this section and 7.10 differ, this one says what the code
does.

**Voices (data).** Each family has a `voice` in `data/families.json`: pools of effects per
element class, merged over its group's voice and the default voice (`voices.<group>`,
`voices.default`; a family's own pool replaces the group's for that class):

| Pool          | For                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------- |
| `hero`        | the page's hero picture (default: the family's `S`)                                          |
| `picture`     | other pictures and picture groups; leads with the family's material or signature reveal      |
| `title`       | titles and display headings                                                                  |
| `text`        | subtitles, body text, list paragraphs                                                        |
| `label`       | short text: eyebrows, labels, dates, attributions, names, stat labels (up to 60 characters)  |
| `quote`       | quotations                                                                                   |
| `card`        | cards, items and groups                                                                      |
| `mark`        | icons, small shapes, timeline nodes, badges                                                  |
| `rule`        | rules and rails                                                                              |
| `figure`      | numbers that count (`count-up`, `odometer`, `flip-board`)                                    |
| `transitions` | the deck's rotation of page transitions (3–5, one character)                                 |
| `section`     | transitions into section and closing pages                                                   |
| `ambient`     | the loop kinds the family allows besides its `L` (`fall-loop`, `twinkle`, `breeze`, `float`) |

A pool entry is an effect spec (an id, or `{ effect, params, split, ms, easing }`; `split`
is `ElementAnimation.split`). **Any id may be listed before it is built:** a pick takes only
the pool's built entries (the registry lookup of 7.10), and only when none is built does it
play the first entry's fallback chain. Effects that land later (the gallery effects:
`ripple-ring`, `quake`, `needle-sweep`, `neon-strike`, `skew-settle`, `deal`, `explode`,
`inscribe`, `pendulum`, `fire-flicker`, `letters-converge`, `slider-reveal`) join by adding
their ids to pools and rows to `data/motion-effects.json`; the next run uses them, nothing
else changes. The test `every family's voice names effects of the catalogue, and each pool
has one that plays now` keeps the data honest.

**Picking and variety.** A pool pick for class `c` on page `i` is entry
`(fnv1a(templateId + ':' + c) + i) mod n` of the built entries, so a deck walks through its
pools page by page: neighbouring pages differ whenever a pool has two entries, and two
templates of one family start at different places. Then:

- **Entrance sets differ.** A page's entrance set is the effects of its title, hero, text
  and cards; when it equals the previous page's, the text and card picks move one step on.
- **Plain cap.** On every page at most 35 % of the entrance effects (auto and click) are
  plain `rise` or `fade` (as written: a fallback to `fade` counts). The excess, largest text
  first, then cards, then pictures, takes the class pool's next entry that is not plain.
  Never-animated roles are not counted; brand, nav, logo, QR code and tables keep `fade` and
  count.
- **Signatures generously.** The hero takes `hero` on every page (a `scene` duration, 1800,
  on cover, section, picture and closing pages; 1200 elsewhere); the family's material
  reveal leads the `picture` and `card` pools of the families that have one and is
  picked on every page (the walk applies to the other pools), so a page shows it on
  several elements; title-signature families (chalk, ink wash, neon, Art Deco)
  write every title and heading with it. At most two generated masks play at once (9.9):
  the planner moves a third to the pool's next entry without a mask instead of letting the
  engine turn it into a wipe.
- **Scripts.** Right-to-left pages and text the segmenter cannot split well never take a
  segmented text effect (`text-rise`, `text-blur`, `text-pop`, `chalk-write`, `decode`,
  `typewriter`, `flip-board`, `odometer`): word order breaks while it plays. They take
  `wipe` from the right, `focus-in` or `fade`. `track-in` only on text of 40 characters or
  fewer; a split `word` only on text of 14 words or fewer (longer text splits by line).

**Choreography per page kind.** Page kinds are 7.10's, with `chart` (a chart is the
largest element), `list` (a content or agenda page whose body is a list of two or more
paragraphs) and `comparison` (also two columns of matching structure). Per kind, for decks
and videos (times are v1's order and delays, then fitted to the budgets of 7.10):

| Kind                 | Choreography                                                                                                                                                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| cover                | Hero `hero` at `scene` (a ground picture: the camera `push-in`, the picture `fade` 1200, the title takes the signature); title `title` split by word, 1000; eyebrow and labels `label`; subtitle `text`; brand last `fade`. An ambient loop (below)                                                    |
| section              | A section number counts (`figure`) or pops by grapheme (`text-pop`); the heading `title` split by grapheme when it has three words or fewer; rules `draw-on` from the centre; the picture `hero` at `scene`; transition from `section`                                                                 |
| stats                | Figures `figure`; four or more figures with the page, rippling from the reading start (`grid-ripple`, 120 a step), two or three on clicks (v1); a bar, rail or ring beside a figure `progress-fill`s with it (same start and duration); labels `label` 300 after their figure; the largest figure 1600 |
| list                 | Title `title`; the list's paragraphs step in on clicks (v1, by paragraph) with `text`; numbers in an agenda `figure`; the picture `picture` first                                                                                                                                                      |
| content, two-content | Title `title`; text `text`; pictures `picture`; cards `card` rippling from the reading start (100 a step)                                                                                                                                                                                              |
| picture              | The camera `push-in`; the picture `hero` at `scene`; its caption `label` after 60 % of it; the title after                                                                                                                                                                                             |
| quote                | The quotation mark (a short text of quote marks, or an ornament) `mark` with `overshoot`; the quote `quote` split by word (by line over 40 words), 1000; the attribution `label` +500; a portrait `iris`                                                                                               |
| timeline             | The rail draws (`route-draw` along it, `draw-on` from the top when upright), then the nodes pop in order as the head passes them (`mark`), their labels `label` 100 after (7.10's routes and v1's rails)                                                                                               |
| chart                | The title, then `chart-grow` 1400, then the legend and notes                                                                                                                                                                                                                                           |
| comparison           | The left side's elements reveal from the left (`wipe`, `diagonal-wipe` or the `card` pool's directional entry), the right side's from the right, on a click in presentations, 600 later elsewhere; matching elements take the same effect                                                              |
| team                 | Portraits `iris` (or `picture`) rippling from the centre of the grid (100 a step), names `label` 150 after their portrait                                                                                                                                                                              |
| closing              | Title `title` split by word; the CTA `scale-in` with `overshoot`, then `underline-draw` once (a second effect, emphasis); contacts `label`; the deck's accent (a stamp); transition from `section`; celebratory tags a `confetti` burst on the title                                                   |

Posts, banners, invitations, cards and announcements use the cover's choreography within
their 2.5 s intro (an invitation's frame `draw-on` first); websites use the pools for their
headings, pictures and cards on scroll reveal and v2's hover and parallax; apps and logos
stay as in 7.10.

**Transitions.** Decks and videos: the cover from black (`fade` 900); a page showing the
picture of the page before `morph`; section and closing pages a `section` pick; other
pages walk the `transitions` rotation (one step per page); a page never repeats the
transition of the page before (it takes the pool's next one); the
`theatrical` look's curtains and the reels' cuts as 7.10; a parallax-set template's push
becomes `parallax-push`. Websites none (except kitsch-web), apps `shared-axis`.

**Ambient loops.** On the pages that may loop (7.10: deck cover, section and closing
pages; every video, story and intro page; animated websites' hero bands), at most three
loops a page and two loop kinds a document:

| When                                                                            | Loop                                                                                |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Tags or name: winter, snow, Christmas                                           | `fall-loop` snow over the ground picture or the largest backdrop (60 % of the page) |
| Spring, blossom, sakura, wedding, Valentine, Mother's Day                       | `fall-loop` petals                                                                  |
| Autumn, harvest, Thanksgiving, maple                                            | `fall-loop` leaves                                                                  |
| Birthday, party, celebration, carnival, graduation, New Year                    | `fall-loop` confetti (slow), and a `confetti` burst on the closing or intro title   |
| Night, stars, Diwali, Eid, Ramadan, Qixi, Christmas, galaxy, `dark-ground` look | `twinkle` on up to three small ornaments (2 % of the page or less)                  |
| A cut-out whose picture's subject is a plant, flower, tree, flag or lantern     | `breeze` (pivot at the bottom; at the top for flags and lanterns)                   |
| The family's `L`                                                                | as 7.10                                                                             |

**Report.** The tool's report adds per category and family the share of plain `rise` and
`fade` among entrance effects and the signature uses per template.

**Tool.** `node tools/auto-animate.mjs --v2 …` runs v3 (the flag keeps its name; v2 is
replaced). `motion.version` is 3; a template with `motion.version` 2 or 3 is the planner's
own work and is replanned. `tools/motion-frames.mjs <id…> --out <dir> [--html]` renders the
review frames: per page a strip of six moments played by the show's own player (the
artboard dev harness's `__playPage`), and the HTML export as one playable page.

Acceptance (`choreograph.test.ts`, `families.test.ts`, `auto-animate-v2.test.ts`):
`every family's voice names effects of the catalogue, and each pool has one that plays now`,
`a pool pick takes a built entry and walks the pool page by page`, `an unbuilt pool entry
joins once the registry has it`, `at most 35 % of a page's entrances are plain rise or fade`,
`no two neighbouring pages share an entrance set`, `the family's signature appears on
several elements of a page`, `ink wash bleeds ink and chalk writes on every page`,
`right-to-left pages take no segmented text effects`, `stats count up together and their
bars fill with them`, `a timeline's nodes pop in order along the rail`, `a deck walks its
transition rotation`, `festive and seasonal templates get an ambient loop`, `v2's work is
replanned`, and the storyboards of section 8 as updated there.

### 7.12 v3 with the gallery effects, batch 3 and batch 4 (2026-10-22)

The effects of 9.12 to 9.14 joined v3's voices (owner's family lists, 2026-10-22). Pool
entries need no code: an id in a pool plays once it is registered (7.11). The rest are
rules: which elements an effect suits, a second effect once a document, loops by subject,
one showpiece loop, the website's scroll and hover pieces and the app's screen changes.
Where this section and 7.11 differ, this one says what the code does.

**Pools** (`data/families.json`; a family's own pool replaces its group's, so it repeats
what it keeps):

| Effect                             | Pool        | Families                                                                                     |
| ---------------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| `radial-stagger`                   | card        | vector-flat, interface-ui, generative, geometric-ornament, professional                      |
| `skew-settle`                      | card        | constructivist, neo-brutal, pop-maximal (7.11), anime-game, comics                           |
| `deal`                             | card        | ephemera, collage-scrapbook (7.11), illuminated, vector-flat                                 |
| `explode`, `callout-draw`          | card        | technical, architecture, vector-3d, natural-history, interface-ui                            |
| `inscribe`                         | title, rule | pen-line, illuminated, technical, cartographic, ink-wash, art-nouveau, dark-gothic           |
| `pendulum` (1600 ms, `period` 800) | mark        | paper-layers, fold-cut, toy-clay, puppet-stage, picture-book                                 |
| `letters-converge`                 | title       | art-deco, pop-maximal (7.11), art-nouveau, photo-editorial, professional                     |
| `neon-strike`                      | title       | digital-neon (7.11), signage, atmosphere; kitsch-web's labels (its titles stay WordArt, 8.4) |
| `needle-sweep`                     | mark        | technical, interface-ui, professional, vector-3d                                             |
| `slider-reveal`                    | picture     | photo-editorial, photo-process, architecture, natural-history, professional                  |
| `row-build`                        | picture     | weave-knit, stitch-textile, pixel-retro, newsprint-xerox                                     |
| `carve`                            | picture     | wood-metal-craft (7.11), ephemera, relief-print, architecture                                |
| `drip`                             | picture     | tile-glass-ceramic, expressive, dark-gothic, oil-paint, neo-brutal                           |
| `build-up`                         | card        | architecture, constructivist, swiss, neo-brutal, toy-clay                                    |
| `film-burn`                        | picture     | photo-film, photo-cinematic, collage-scrapbook (and its transitions); never a cut-out        |
| `axis-morph`                       | title       | swiss, constructivist, neo-brutal, interface-ui                                              |

**What an entry suits** (beyond 7.11's scripts and lengths):

- `radial-stagger`: a group of three or more children; `explode`: a group with two or
  more parts (children that are not lines or text); `callout-draw`: a group with a line
  and a text among its children. `deal` and `inscribe` also suit a lone element (their lone
  forms, 9.13).
- `inscribe`: text, lines, shapes, groups and SVG pictures, never a raster picture.
- `slider-reveal`: a picture over another picture of the same box (within 2 % of the
  page): the "after". When it suits a picture it leads the pool, as a material signature
  does.
- `needle-sweep`: an element named as a needle (`needle`, `pointer`, `hand`, `dial`,
  `gauge`, or the Chinese for a pointer); such an element takes the `mark` pool even when it is long and thin like
  a rule. It is no longer a figure effect: on a number it turned the text about its foot.
- `axis-morph`: text in a hosted family with a `wdth` axis; `from` is the family's
  narrowest width with its lightest hosted weight (`wdth 75, wght 300`).

**The emphasis** (pool `emphasis`): once a document, on its first page (a deck's cover, a
post, an intro, a website's first page), a second effect after its target has landed (80 %
of the target's entrance, as the closing CTA's underline): `quake` (`amount` 8, 1200 ms)
on the title; `ripple-ring` (`rings` 2, 1400 ms) on the CTA, else an icon or a small
mark (2 % of the page or less). The pool walks by the template's id; when the pick has no
target, the other entry. `ripple-ring`: interface-ui, digital-neon, cartographic,
atmosphere, quiet-minimal; `quake`: neo-brutal, comics, meme, cartographic. Not in apps
or logos.

**Loops by subject** (pool `ambient`, on 7.11's loop pages, within its three a page): a
picture whose subject (the image library's) or name speaks of fire (fire, flame, candle,
torch, campfire, bonfire, hearth, forge, ember) takes `fire-flicker`; of a lamp (lamp,
lantern, candle, bulb, chandelier, neon) `lamp-flicker`; one of each a page, fire first.
`fire-flicker`: dark-gothic, atmosphere, wood-metal-craft, illuminated; `lamp-flicker`:
dark-gothic, illuminated, atmosphere, quiet-minimal.

**The showpiece** (pool `ambient`): at most one a document, on its first page, from the
family's showpieces in this order, the first whose gate opens and that has a carrier:

| Showpiece       | Gate (`fnv1a(id + ':' + effect) mod n`) | Carrier                                                                                                                                                                                                                                                                                                     | Families                                                                                                                                                          |
| --------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shader-bg`     | `mod 5 = 0` (a fifth)                   | a shape without a picture fill covering 85 % of the page (websites: the full width of the first band, half a viewport to one and a half tall: a hero, not the whole page); `preset` from the family's list by the id; `colors` the shape's own fill, then the template's palette; `intensity` 0.5, 20000 ms | 9.14's preset table: aurora, mesh-gradient, flow-field, film-grain, liquid-chrome, noise-clouds, sunset-bands, starfield, caustics, plasma-soft by family (below) |
| `infinite-zoom` | `mod 3 = 0`                             | the ground picture (60 % of the page or more) without a loop, 12000 ms; it plays `ken-burns` (catalogue params), never `infinite-zoom`: no picture is marked as nested, and a plain photo's copies read as hard-edged rectangles                                                                            | surreal-dream, generative, photo-aerial, photo-cinematic                                                                                                          |
| `turntable-3d`  | `mod 3 = 0`                             | a cut-out picture, else the hero picture under 60 % of the page                                                                                                                                                                                                                                             | photo-studio, vector-3d, professional                                                                                                                             |
| `mesh-drift`    | `mod 3 = 0`                             | a shape or picture covering 60 % of the page without a loop                                                                                                                                                                                                                                                 | vector-flat, interface-ui, atmosphere, digital-neon                                                                                                               |

Shader presets by family: aurora (atmosphere, photo-aerial, digital-neon, surreal-dream),
mesh-gradient (professional, vector-flat, interface-ui), flow-field (generative,
technical, cartographic, quiet-minimal), film-grain (photo-film, photo-cinematic,
photo-process, newsprint-xerox), liquid-chrome (vector-3d, pop-maximal, digital-neon),
noise-clouds (picture-book, watercolour, atmosphere, impressionist), sunset-bands
(pixel-retro, pop-maximal, art-deco, kitsch-web), starfield (atmosphere, anime-game,
surreal-dream, dark-gothic, picture-book), caustics (photo-editorial, gouache,
quiet-minimal), plasma-soft (pop-maximal, toy-clay, kitsch-web). A shader changes the
page's still look (thumbnails show its still frame), hence a fifth of the templates whose
first page has such a backdrop.

**Websites** (`full`, pool `web`): the scroll and hover pieces of 9.11 where the page has
what they need, each at most once a page unless it says otherwise:

| Piece                          | Where                                                                                                                                                                                                         | Gate        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `scroll-fade`                  | the first band's largest decoration, never content (9.34; `opacity` 0.2, `over` 0.6)                                                                                                                          | `mod 2 = 0` |
| `scroll-value`                 | a figure that would count up (7.11's figures) takes `scroll-value` over its band instead (its reveal a fade), all figures of the page                                                                         | `mod 3 = 0` |
| `sticky-stack`                 | three or more cards of one band in one column (each at least half the page wide, overlapping across)                                                                                                          | always      |
| `h-scroll`                     | an element wider than the page                                                                                                                                                                                | always      |
| `pin-scrub` and `scroll-scrub` | a band with three pictures or more on one box, or two that are not a compare: the band pins (`length` one viewport a picture after the first) and each later picture fades in its slice instead of its reveal | always      |
| `hover-tilt`                   | the large cards (`item`, 9.31) take it instead of `hover-lift`                                                                                                                                                | `mod 2 = 0` |
| `marquee`                      | 6.4's band (a family whose `L` is not the marquee)                                                                                                                                                            | always      |
| `axis-lens`                    | the first band's title in a family with axes (as `axis-morph`), on hover                                                                                                                                      | `mod 2 = 0` |

The pool says which a family uses: by default `scroll-fade`, `scroll-value`,
`sticky-stack`, `h-scroll`, `pin-scrub`; graphic design, digital and animation and moods
add `hover-tilt`; pop-maximal, signage and kitsch-web the `marquee`; swiss,
constructivist, neo-brutal and interface-ui `axis-lens`. `fixed-backdrop` and
`scroll-theme` stay template-set: they need a page built for them (sections without fills
of their own, colours chosen to change). An element with a scroll piece keeps its scroll reveal (but for the pinned pictures and the scroll values above); scroll parallax (7.10) leaves pinned bands and elements with a scroll piece alone.

**Apps** (`subtle`): the first screen fades in (300); a later screen arrives by
`container-transform` (360) when it opens on a large picture (a quarter of the first
viewport or more, its top in the first tenth), by `fade-through` (300) when it is a tab switch
(a `nav` element on the same box as the screen before's, drawn differently: another tab
lit; the same bar as drawn is a step deeper), else by
`shared-axis` (300). `tap-press` (120, on press) goes on every CTA; in interface-ui also on
cards (`item`) and navigation.

Acceptance (`voice.test.ts`): `group effects play only on groups that have their parts`,
`slider-reveal leads on a picture over another of the same box`, `a needle sweeps; a
number never does`, `axis-morph only on a hosted family with the axis, from its narrowest
width`, `the emphasis plays once a document, after its target lands`, `pictures of fire and
lamps flicker`, `one showpiece a document, on its first page, behind the gate`, `a shader
background takes the shape's colours and the template's palette`, `websites take scroll
pieces where the page has what they need`, `app screens arrive by container transform,
fade through or shared axis; CTAs press`.

### 7.13 Every on-screen design moves (2026-10-22)

**Why.** Every document now has an animation switch (never, follow the system's
reduced-motion setting, always), so a viewer who wants stillness gets it whatever the
template does. The owner therefore widened the scope (2026-10-22): every design that can
usefully move on a screen gets motion. Where this section and 7.6, 7.10 to 7.12 differ, this
one says what the code does.

**Gates.** `levelOf` gates only websites now (60 % `full`, the rest `hover`):

| Category                                                                                                                         | Level    | Notes                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| mobile-app                                                                                                                       | `subtle` | every app: Material-quality motion (below)                                                       |
| social-post, banner, invitation, card, announcement, quote, poster, flyer, infographic, photo-collage, youtube-thumbnail         | `intro`  | every design shown on screens; posters and flyers are widely used digitally                      |
| logo                                                                                                                             | `reveal` | every logo                                                                                       |
| resume, business-card, letterhead, doc, worksheet, planner, calendar, newsletter, brochure, menu, certificate, email, whiteboard | `none`   | print and document categories stay still; a page transition or time auto-animate wrote comes off |

`writable-grid` still means no motion; hand-made motion is still never touched.

**Apps: Material-quality motion.** The hand-made app flagships (`APP_FLAGSHIPS` in
`flagship-motion-crafts.test.ts`) are the standard:

- _Arrivals:_ the first screen fades in (300); a later one by `container-transform` (360),
  `fade-through` (300) or `shared-axis` (300), as 7.12 decides.
- _Content on first view:_ each screen's header and blocks `rise` 8 px in 280, 40 ms apart
  (eight at most staggered); the primary button `scale-in` 300; the first screen's largest
  picture its `appS` (450); everything within 600 (4.17). Status bar, tab bar (`nav`) and
  home indicator never enter.
- _Presses:_ `tap-press` (120, trigger `hover`, played on press) on every button (`cta`),
  tab (`nav` of 5 % of the screen or less), card or row (`item`) and every element that
  links somewhere, in every family (7.12 kept cards and tabs to interface-ui).
- _Links:_ a button, card or row without a `link` gets one, in this order: the other screen
  whose title or first heading appears in its text (case and spacing ignored, three
  characters or more); for a card or row, the nearest later screen that arrives by
  `container-transform` (the detail it opens); for a button, the next screen. Else none.
  Links the template has are kept; auto-animate only adds. The plan carries them per page
  (`links`), and the writer writes `link: { page }`.

**Designs shown on screens (`intro`).** One considered entrance sequence on each page, at
most two loops a page (7.11's ambient loops, the family's `L`, the 7.12 subject loops and
showpiece share the two), no clicks (v1 plans clicks only in presentations). The post,
banner, invitation, card and announcement choreographies stay (4.20, 7.11); the new
categories get their own page kinds:

| Category          | Kind          | Choreography                                                                                                                                                                                                                                                                                      | Budget |
| ----------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| poster, flyer     | `poster`      | A hero reveal (the `hero` pool at `scene`, 1800 for a material signature), then a type sequence: the title split by word, then every other text in reading order, each at least 150 after the one before; the CTA `scale-in` and its underline last                                               | 3200   |
| infographic       | `infographic` | The title, then the data and diagrams built top to bottom: charts `chart-grow`, figures count (`figure`) with their bars filling, icons and nodes `mark`, connectors and rules draw (`rule`), routes and rails as 7.10, four or more units rippling; each block at least 150 after the one before | 4500   |
| photo-collage     | `collage`     | The pieces arrive in sequence: the largest with the hero's signature, the others from the `picture` pool, in reading order (top first, then the reading start), 160 apart; the title and text start 200 after the last piece                                                                      | 3200   |
| youtube-thumbnail | `thumbnail`   | The post's choreography, quicker: a thumbnail is glanced at                                                                                                                                                                                                                                       | 2000   |
| quote             | `post`        | The post's choreography; the quotation takes the `quote` pool and its mark and attribution 7.11's quote rules, by role                                                                                                                                                                            | 2500   |

**Still no motion.** Résumés, business cards, letterheads, docs, worksheets, planners,
calendars, newsletters, brochures, menus, certificates, emails and whiteboards are read on
paper or as documents; they stay still. Their templates may still be presented, but
auto-animate plans nothing for them (`skip: 'print-first'`).

**Run.** The catalogue is replanned once, at the end, with
`node tools/auto-animate.mjs --v2 --all`; the dry run prints the templates it would change
per category (`by category: …`).

Acceptance (`scope.test.ts`): `every app, post, poster, infographic,
collage, thumbnail and logo is animated; websites keep their gate`, `print and document
categories stay still`, `app buttons, cards, rows and tabs press in every family`, `app
cards and buttons link to the screen they open`, `app status and tab bars never enter`,
`an intro page has at most two loops and no clicks`, `a poster reveals its hero, then its
type in sequence`, `an infographic builds its data and diagrams in order`, `a collage's
pieces arrive in sequence before its text`.

### 7.14 Layered scenes: depth parallax on slides (2026-10-22)

**Why.** No template used the `depth-parallax` camera: slides got parallax only from the
`parallax-push` transition, websites from `scroll-parallax`. The owner wants real
parallax on slides: layered scenes whose background, subject and foreground move at
different depths. Where this section and 5.1, 7.10 or 7.11 differ, this one says what the
code does.

**A layered scene** (`sceneDepths`, `depth.ts`) is a deck or video page (presentation,
video, mobile-video, social-story) whose top-level elements (the camera moves only those)
hold layers over one another:

- the _backdrop_: the largest picture that is a ground (`deco: ground`), spans the page
  edge to edge in width or height, or covers 40 % of the page or more; not a cut-out, not a
  texture, not rotated (a rotated picture cannot pan inside its frame); and
- over it, later in z-order and lying at least half on it, a front layer: a _cut-out_
  (the image library's), an _inset_ picture (2 % of the page or more, smaller than the
  backdrop), or _text_ (a text, or a group of text without pictures; not footers, page
  numbers or decorations).

A cut-out of 2 % of the page or more over a texture or a plain ground (no backdrop) is a
scene too: the subject floats over a still page. A cut-out covering 60 % of the page or
more is an overlay (doodles, a trail the page's items sit on), not a subject: it makes no
scene and does not move. Pages with neither are not scenes, so a
picture beside its text (a split page) keeps 7.10's camera.

**Depths by role and z-order**, written on the scene's elements (`depth`):

| Layer                                                                                                                                                       | Depth                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| The backdrop                                                                                                                                                | −1; −0.6 under a cut-out that stands on it (5.2's 2.5D)       |
| An inset picture                                                                                                                                            | 0 (the page plane: the backdrop slides behind it)             |
| Text over the backdrop, and a panel it sits on (a plain or `card` shape behind it holding its centre, under 40 % of the page, not a band from edge to edge) | +0.3                                                          |
| A cut-out                                                                                                                                                   | +0.5 over a larger picture holding its centre (2.5D), else +1 |

A cut-out over a picture keeps 5.2's pair (they part by 1.1 % of the page width, so the hole
it leaves in its own photo never shows); one over a still page moves 1 %. Text moves 0.3 %
of the page width (6 px on a 1920 px slide): legible, and never on a far layer (5.1).
Ornaments, solid grounds, bands and scrims stay on the page plane.

**The camera.** `depth-parallax` moves the pictures and every element whose `depth` is
written (9.7 kept text still; written depths now move: only auto-animate's scenes and an
author write them). One camera a page: the scene's camera replaces 7.10's `push-in` or
`drift` on that page; other pages keep theirs. An entrance that clips its picture (`wipe`,
`iris`, a material reveal) composes with the camera's frame cover (9.26), so the hero keeps
its signature.

**Which pages.** One or two a deck: candidates are the scene pages, in presentations only
the camera's pages (cover, section, picture, closing: 5.1), in videos and stories any page.
They rank cover first, then section and picture pages, then closing, then the rest; a
cut-out scene before a text scene within a rank; then by page order. The first is taken,
and a second when the deck has five pages or more and another candidate that is not next
to the first.

**Which decks.** A deck with a candidate gets depth parallax when it has a cut-out scene,
when its family lists parallax (7.6), or when `fnv1a(id + ':depth') mod 4` is not 0 (three
in four of the rest), so at least a third of the decks with picture pages have it in every
deck category (7.6's share counts it), with variety: cut-out, inset and text scenes, by
the seeded camera direction (right or up). The parallax push stays on its own rules.

**Websites.** 7.6's share for websites is counted over every website with pictures, the
`hover` ones included (they never parallax), so the parallax set takes at least 34 % of all
picture websites from the `full` ones.

Acceptance (`choreograph.test.ts`, `scene.test.ts`): `a cut-out over a backdrop is a layered
scene with the 2.5D pair`, `a hero picture with text over it is a scene: the backdrop far,
the text and its panel near`, `an inset picture stays on the page plane while the backdrop
slides`, `a picture beside its text is not a scene`, `a deck takes depth parallax on one or
two scene pages, cover first`, `presentations take it only on camera pages`, `depth
parallax moves text whose depth is written`, `at least a third of picture websites take
scroll parallax`.

---

## 8. Ten storyboards

Acceptance examples: auto-animate v2 must produce these (times within ±10 %, the same
effects and order), and the five review frames of each page must look as described. Times
are ms from the page's start (after its transition); "click n" is the n-th click step.
Element names are the templates' roles and texts. Two storyboards use planned templates;
their fixtures are described so the tests can build them now.

As tested (7.10, `packages/templates/src/auto-animate-v2.test.ts`, golden plans planned
as if every effect existed): each storyboard's family, palette, transitions, hero
effects, order and times where 7.10 builds them. The tests force the gate for 8.5 and
8.9 (their templates' hashes fall outside it). Not yet produced, so not asserted:
sweep-follow captions, synced bars, the 8.4 detail picture's `popup-slam` (it takes `P`),
8.8's paw-trail `parts-reveal` and tape, and 8.9's fan, ellipses and triangles (7.10,
Not yet). In 8.4 the WordArt bounce is the kitsch family's `T`; in 8.5 `fold-up` is the
paper family's app signature (`appS`).

### 8.1 Woodcut export deck: `presentation-local1000-ethiopian-coffee-ceremony-buna-export-g20368`

Presentation · `woodcut` (relief-print) · look `printmaking` · 7 pages. Palette: `S`
`ink-roll`, `T` `text-rise`, `P` `ink-roll` one pass (smaller pictures), `X` `press`,
`X2` `push`. No loops. Footer bands and page numbers never move.

| Page       | ms                    | Element                                                 | Effect                                                                                                                                            |
| ---------- | --------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| p1 title   | 0                     | Woodcut picture, right half (1090×1080)                 | `ink-roll` from the left, 2 passes, 1800 (speckled at 1100, solid at 1800)                                                                        |
|            | 600                   | Eyebrow "SELAM BUNA · …"                                | `rise` 500                                                                                                                                        |
|            | 800                   | Title "The Buna / Ceremony"                             | `text-rise` by line, 2 lines 90 apart, 900                                                                                                        |
|            | 1500                  | Subtitle                                                | `rise` 600                                                                                                                                        |
|            | 1800                  | Small picture frame (317×256)                           | `ink-roll` 1 pass, 800 (ends 2600)                                                                                                                |
| → p2       | transition            |                                                         | `press` 1000 (the cover lifts off like a pulled print)                                                                                            |
| p2 stats   | 0                     | Picture, right (880×1080)                               | `ink-roll` from the right (the deck alternates sides), 1400                                                                                       |
|            | 400                   | Eyebrow "01 · THE ORIGIN"                               | `rise` 500                                                                                                                                        |
|            | 550                   | Stat "2,200" (the hero figure, 1180×235)                | `count-up` 1600, `settle`; "METRES · FARM ELEVATION" `rise` +300                                                                                  |
|            | 1100                  | Title "Where Coffee / Was Born"                         | `text-rise` 800                                                                                                                                   |
|            | 1400                  | Body                                                    | `rise` 560                                                                                                                                        |
|            | click 1               | Card with "8+" and "3" and their labels (one card unit) | card `rise` 400; figures `count-up` 1000, 150 apart; labels +300                                                                                  |
|            | click 1 +600          | Strip picture (616×192) and caption bar                 | `ink-roll` 900; caption by `sweep-follow`                                                                                                         |
| → p3       |                       |                                                         | `press`                                                                                                                                           |
| p3 picture | 0                     | Picture, left (820×1080)                                | `ink-roll` 2 passes, 1800 (`scene`: a picture page)                                                                                               |
|            | 700                   | Eyebrow, title, body                                    | `rise` 500, `text-rise` 800 (+150), `rise` 560 (+250)                                                                                             |
|            | 1600                  | Small picture (583×211), caption                        | `ink-roll` 900; caption `sweep-follow`                                                                                                            |
| → p4       |                       |                                                         | `push` (`X2`: the offer section)                                                                                                                  |
| p4 content | 0                     | Picture, right (678×972, SVG)                           | `ink-roll` 1400                                                                                                                                   |
|            | 300                   | Eyebrow, title                                          | `rise`, `text-rise` +150                                                                                                                          |
|            | 1000                  | Three products (heading + label pairs)                  | not data groups, so no clicks: they `rise` 120 apart with the page (ends 1900)                                                                    |
| → p5       |                       |                                                         | `press`                                                                                                                                           |
| p5 picture | 0                     | Picture (1244×1080)                                     | `ink-roll` 1800                                                                                                                                   |
|            | 900                   | Inner picture (955×557), caption bar                    | `ink-roll` 1 pass 900, caption `sweep-follow`                                                                                                     |
|            | 1200                  | Title "Shipment-ready / micro-lots…"                    | `text-rise` 800 (ends 2000)                                                                                                                       |
| → p6       |                       |                                                         | `press`                                                                                                                                           |
| p6 stats   | 200                   | Process strip (SVG, 1730×346)                           | `ink-roll` left to right 1600                                                                                                                     |
|            | ≈390, 790, 1190, 1590 | Labels "Grower cooperatives" … "Sample dispatch"        | `rise` 320 each as the roller passes its centre (`sweep-follow`)                                                                                  |
|            | 1900                  | Title "Green coffee in 60 kg GrainPro bags…"            | `text-rise` 800                                                                                                                                   |
|            | click 1               | Six stats in one band                                   | `grid-ripple` left to right 100 apart; each `count-up` 1000 ("84+", "3", "100%", "300+", "40+"; "48 h" is a duration and counts too); labels +300 |
| → p7       |                       |                                                         | `push` (`X2`, closing)                                                                                                                            |
| p7 closing | 0                     | Picture, right (920×1080)                               | `ink-roll` 1400                                                                                                                                   |
|            | 400                   | Eyebrow, title "Let's Share / a Cup"                    | `rise`, `text-rise` 900 (+150)                                                                                                                    |
|            | 1300                  | Body, then label and contacts                           | `rise` 100 apart (ends 2300)                                                                                                                      |
|            | 1600                  | Small picture, caption bar                              | `ink-roll` 800, `sweep-follow`                                                                                                                    |
|            | 2200                  | Word "buna" (label, top right, 582×150)                 | `stamp` 400 (the deck's one stamp: a hand-cut word)                                                                                               |

PowerPoint: every `ink-roll` exports as `wipe` from its side, `press` as Peel Off (wipe
fallback); count-ups as fades (notice).

### 8.2 Route deck: `presentation-kilimanjaro-charity-climb-tl022`

Presentation · `gouache-flat` (gouache), `prof-nonprofit` · look `shaped-pictures` · 7
pages. The template's uniform `fade 550` transitions are placeholders (7.8) and are
replaced. Palette: `S` `brush-reveal` matte, `T` `text-rise` by word, `P` `iris` (shaped
pictures), `X` `brush-wipe`, `X2` `parallax-push`; `R` `route-draw`. Loop: `wiggle` on the
summit flag (title, route and closing pages only).

| Page              | ms                                     | Element                                                | Effect                                                                                                                                    |
| ----------------- | -------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| cover title       | 0                                      | Mountain picture (full bleed), scrim (ground)          | Camera `push-in` 1.00 → 1.04 over the sequence + 4 s; the picture `fade` 900 from black (first page)                                      |
|                   | 400                                    | Title "Climb for / Clean Water"                        | `text-rise` by word, 4 words 60 apart, 900                                                                                                |
|                   | 1200                                   | Body "Twelve volunteers…"                              | `rise` 600                                                                                                                                |
|                   | 1450, 1600                             | Date, brand                                            | `rise` 400, `fade` 400 (ends 2000)                                                                                                        |
| → why             |                                        |                                                        | `parallax-push` 1000 (the mountain far, the scrim with it)                                                                                |
| why two-content   | 0                                      | Water picture (730×730)                                | `brush-reveal` matte, 3 strokes, 1200                                                                                                     |
|                   | 300                                    | Title, body                                            | `text-rise` 800; `rise` +250                                                                                                              |
|                   | 900                                    | "40" and "village taps planned" (one stat group)       | `count-up` 1200, label +300                                                                                                               |
|                   | 1600                                   | Body below                                             | `rise` (ends 2200)                                                                                                                        |
| → ascent          |                                        |                                                        | `brush-wipe` 900                                                                                                                          |
| ascent timeline   | 0                                      | Mountain picture                                       | still (seen before; camera `drift` up 1 % so the climb feels upward)                                                                      |
|                   | 0                                      | Title card and its title, date                         | card `rise` 400, title `text-rise` +100, date +250                                                                                        |
|                   | 500                                    | Route ("climbing-route", a path)                       | `route-draw` 2600, follower: a 16 px accent dot riding the head                                                                           |
|                   | 500, 950, 1440, 1740, 2360, 2710, 3100 | Nodes 1–7 (circle + number)                            | `squash-pop` (`spring-gentle`) as the head passes each; heading and altitude `rise` 320 +100 (`sync`)                                     |
|                   | 3100                                   | Summit flag ("summit-flag", ornament line)             | `draw-on` 500, then `wiggle` loop (±3°, 2 s)                                                                                              |
| → team            |                                        |                                                        | `parallax-push`                                                                                                                           |
| team              | 0                                      | Title, body                                            | `text-rise` 700, `rise` +200                                                                                                              |
|                   | 500                                    | 12 portraits in 2 rows                                 | rows, not cells (12 people, 4.10): row 1 at 500, row 2 at 600; each portrait `iris` 500, 40 apart within its row; names +150 (ends ≈1650) |
| → goal            |                                        |                                                        | `brush-wipe`                                                                                                                              |
| goal stats        | 0                                      | Title "£24,000 makes it happen."                       | `text-rise` 800                                                                                                                           |
|                   | 250                                    | Date                                                   | `rise`                                                                                                                                    |
|                   | 500                                    | "£9,600" + "raised so far"; progress bar (chart shape) | `count-up` 1600 and the bar `progress-fill` 1600 `sync`ed; label +300                                                                     |
|                   | 700–1500                               | "£0", "£12,000", "£24,000" and the midpoint tick       | `fade` as the bar's edge passes them (`sweep-follow`); "£24,000" waits for the end                                                        |
|                   | 2100                                   | Body "£14,400 to go…"                                  | `rise`                                                                                                                                    |
| → donations       |                                        |                                                        | `brush-wipe`                                                                                                                              |
| donations content | 0                                      | Title, body                                            | `text-rise`, `rise`                                                                                                                       |
|                   | click 1, 2, 3                          | £25, £60, £400 tiers (price, heading, body, rule)      | price `count-up` 900, heading `rise` +200, body +100, rule `draw-on` 500 +100                                                             |
|                   | with click 3 +900                      | "The full £24,000 plan" heading and body               | `rise` (they belong to the last group by position)                                                                                        |
| → close           |                                        |                                                        | `parallax-push` (`X2`, closing)                                                                                                           |
| close             | 0                                      | Water picture (550×550)                                | `brush-reveal` 1200                                                                                                                       |
|                   | 300                                    | Title "Help turn the taps on."                         | `text-rise` by word 900                                                                                                                   |
|                   | 900                                    | Body                                                   | `rise`                                                                                                                                    |
|                   | 1300                                   | CTA "wellspringcollective.org/give"                    | `scale-in` `overshoot`, then `underline-draw` hand +300                                                                                   |
|                   | 1800–2100                              | Date, contact, brand                                   | `rise` 100 apart                                                                                                                          |

### 8.3 Risograph website: `website-aangan-print-fair-g12150`

Website · `risograph` (screen-print) · look `long-scroll` · 3 pages, Hindi. Passes the
gate (full web motion). Palette: `S` `plate-register` (pink and teal plates from the
palette), `T` `text-rise` by word (Devanagari never splits by grapheme), `P` `iris` (the
circle-framed detail picture), `X` none (site pages navigate), hover: plates misregister.

| When                       | Element                                    | Effect                                                                                                                                                                                           |
| -------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| load 0                     | Nav (brand, three links, active underline) | `fade` 200; links `hover-underline`                                                                                                                                                              |
| load 0                     | Hero picture (1440×790)                    | `plate-register` 1100, 2 plates offset 18 and 22 px, multiplied; `scroll-parallax` depth −0.3                                                                                                    |
| load 300                   | Hero card (820×690) with its contents      | card `rise` 400; title "काग़ज़ खुला, / आँगन खिला।" `text-rise` by word 800 (+100); subtitle `rise` (+250); date `flip-board` 700 (+150); CTA button `scale-in` (+200), `hover-fill` (ends ≈1600) |
| features 1 enters (15 %)   | Heading, body                              | `text-rise` 700; `rise` +200                                                                                                                                                                     |
|                            | Circle-framed picture (310×370)            | `iris` 900 with a 2-plate `plate-register` inside it; `scroll-parallax` +0.15 (it floats over the card)                                                                                          |
| features 2 enters          | Heading "मेले में क्या मिलेगा"             | `text-rise` 700                                                                                                                                                                                  |
|                            | Three cards (collection)                   | `grid-ripple` 100 apart, each `rise` 560; hover: `hover-lift` and the card's colour plate slips 3 px (`micro`)                                                                                   |
| cta enters                 | Heading, body, button, caption             | `text-rise`, `rise` +200, `scale-in` +200, caption `fade` +200                                                                                                                                   |
| footer                     | —                                          | never animates                                                                                                                                                                                   |
| "कार्यक्रम" page, features | Three time rows (14:00, 15:00, 16:00)      | `pin-scrub` is not used (no large picture); rows `rise` 120 apart; the times `flip-board` 700                                                                                                    |
| Present                    | The exported site, full screen             | scrolls, reveals, hovers, nav links switch pages; Esc leaves                                                                                                                                     |

Reduced motion: everything visible at load, hovers change colour only.

### 8.4 Parody website (kitsch-web): fixture `website-mexico-courtyard-nights-g10039` as `web1`

The parody templates are planned (3.12); until the first lands, the acceptance test runs on
`website-mexico-courtyard-nights-g10039` with its `styles` replaced by `["web1"]` (same
sections: nav, hero with a framed picture and a detail picture, features list, gallery,
CTA, footer). Palette: `S` `window-drag` and `popup-slam`, `T` `wordart-bounce`, `P`
`pixel-resolve`, `X` `checkerboard` for nav page changes, loops `blink`, `marquee`,
`rainbow-cycle`, `rotate-loop` (steps), `stuck-progress`; `cursor-trail` on.

| When            | Element                                           | Effect                                                                                                                                              |
| --------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| load 0          | Nav band, brand "Patio abierto"                   | nav `fade` 200; brand `glitter` loop (stops at 5 s)                                                                                                 |
| load 100        | Hero frame card + picture (the "window", 530×610) | `window-drag` from off the right edge, 900 at 8 fps along a wobbly path, 3 fading trail copies                                                      |
| load 300        | Title "La noche / cabe en un patio."              | `wordart-bounce` 1200 then a slow wave and `rainbow-cycle`, stopping at 5 s                                                                         |
| load 1000       | Detail picture (270×240), overlapping the window  | `popup-slam` (3 frames, shakes twice) — the "pop-up"; then `rotate-loop` in `steps(8)`, 2 s a turn, as an "under construction" badge (stops at 5 s) |
| load 1300       | Body                                              | `typewriter` 28 cps with a block caret                                                                                                              |
| load 1500       | CTA pill "Ver el programa"                        | `scale-in` on threes; `blink` 3 times (1 Hz) then steady; hover: the text blinks, the fill inverts                                                  |
| load 1600       | Caption "Un festival pequeño…" (a full-width row) | `marquee` 60 px/s inside its box, pauses on hover; the page's pause toggle appears                                                                  |
| features enters | Heading                                           | `wordart-bounce` without the loop (one per page)                                                                                                    |
|                 | Three items, each with a rule (1280×2)            | each rule `stuck-progress` (choppy jumps to 99 %, holds 1.6 s, 100 %), items 300 apart; heading and body of each item `typewriter` after its bar    |
| gallery enters  | Picture (560×560)                                 | `pixel-resolve` 900; heading `popup-slam`                                                                                                           |
| cta enters      | Heading, body, button                             | `popup-slam` on the heading, the button `blink` 3 times                                                                                             |
| footer          | —                                                 | never animates                                                                                                                                      |
| nav click       | Page change inside the exported site              | `checkerboard` 900                                                                                                                                  |
| pointer moves   | —                                                 | `cursor-trail` (12 stars, 600 ms)                                                                                                                   |

Reduced motion: no drag, slam, bounce, blink, marquee, trail or checkerboard; the final
page, readable, with the pause toggle hidden (nothing moves).

### 8.5 Paper-layers app: `mobile-app-kenya-listening-waypoints-g8633`

Mobile app · `paper-layers` · 4 screens. Subtle level (every app since 7.13). Palette:
`S` `fold-up` (onboarding and home hero only, subtle), `T` `rise` 8 px, `P` `scale-in`;
screen transitions `shared-axis` (`container-transform` into a screen that opens on a
picture, `fade-through` between tabs, 7.12).

| Screen / ms                 | Element                                            | Effect                                                      |
| --------------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| home 0                      | Header panel (390×310) with brand, title, body     | panel still; brand and title `rise` 280, 40 apart; body +40 |
| home 80                     | Paper picture (124×137, in its card)               | `fold-up` subtle (rotateX 40° → 0, `spring-snappy`, 450)    |
| home 160                    | "3" and "session choices"                          | `count-up` 600; label +200                                  |
| home 200–360                | Three session rows (rules + heading + time + body) | rules `draw-on` 240; rows `rise` 40 apart (ends ≈600)       |
| home 480                    | Primary button "Compare sessions"                  | `scale-in` 300                                              |
| home                        | Status bar, tab bar                                | never                                                       |
| tap a row                   | → options screen                                   | `tap-press` 120, then `shared-axis` forward 300             |
| tap "Read hand-drum detail" | → detail                                           | `container-transform` from the tapped button's row, 360     |
| tab "Checklist"             | → checklist                                        | `fade-through` 300                                          |

### 8.6 Chalkboard video: `video-jeju-room-study-video-boards-g4419`

Video 1920×1080 · `chalkboard` (chalk) · 3 pages, Korean, labelled "0–4초", "4–8초",
"8–12초". Palette: `S` `chalk-write` (titles), `P` `scribble-in` chalk, `X` `eraser-wipe` 700. Times from the labels (4.18): p1 4000 − 900 (fade in from black) = 3100; p2 and p3
4000 − 700 = 3300; the last page holds +1000. The sequence must end within 45 % of the
page's time (≈1500), so it is compressed.

| Page | ms        | Element                                                                          | Effect                                                                                                |
| ---- | --------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| p1   | 0         | Picture (650×433) on the board band                                              | `scribble-in` chalk grain, 900                                                                        |
|      | 0         | Label "0–4초 \| 예시 시간"                                                       | `fade` 300                                                                                            |
|      | 250       | Title "공간 프로젝트의 / 질문부터 시작하세요"                                    | `chalk-write` by grapheme (Hangul syllable blocks), 2 lines, 900 (24 per block, compressed) with dust |
|      | 1000      | Two bodies                                                                       | `rise` 320, 120 apart                                                                                 |
|      | 1250      | Subtitle                                                                         | `fade` 300 (ends 1550)                                                                                |
| →p2  | 3100      |                                                                                  | `eraser-wipe` 700                                                                                     |
| p2   | 0–1500    | as p1; the heading on the right gets `underline-draw` chalk 400 after it appears |                                                                                                       |
| →p3  | 3300      |                                                                                  | `eraser-wipe`                                                                                         |
| p3   | 0–1500    | as p1; contact `room@example.org` `underline-draw` chalk                         |                                                                                                       |
|      | 3300–4300 | hold                                                                             |                                                                                                       |

Exported MP4: 12.0 s, the labels' timestamps match the video's clock (±1 frame).

### 8.7 Photo mobile video: `mobile-video-epure-garden-drop-g7064`

Mobile video 1080×1920 · `photo-editorial` · look `split-layout` · 1 page. Palette: `S`
`focus-in` under `ken-burns`, `T` `text-rise` by line, `L` `ken-burns`. Depth (a layered
scene, 7.14): the photo −1; the four lines of text over it +0.3; the panels (bands from
edge to edge) and the title on the top one 0.

| ms        | Element                                                   | Effect                                                                                                                                       |
| --------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 0         | Fashion photo (1080×1114, bottom half)                    | `fade` from black 900 (first page), `focus-in` 900, then `ken-burns` 1.00 → 1.08 towards the face (the picture's focus) over the page's time |
| 0         | Camera                                                    | `depth-parallax` (7.14): the photo slides 1 % under the panels, the text over it 0.3 % the other way                                         |
| 300       | Eyebrow "Atelier Neuf"                                    | `rise` 500                                                                                                                                   |
| 450       | Title "Ligne / Épure" (966×364)                           | `text-rise` by line 1000, `reveal`                                                                                                           |
| 1300      | Heading "Encore 3 jours"                                  | `flip-board` on the "3" 700 (a countdown, not a count-up: never counts from 0)                                                               |
| 1600–1960 | "Collection printemps", "Vendredi, 19 h", "@atelier.neuf" | `rise` 320, 120 apart (ends 2280)                                                                                                            |
| page time | —                                                         | sequence 2300 + reading (10 words: 2500, the minimum) = 4800, + 1000 hold at the end → MP4 5.8 s                                             |

### 8.8 Scrapbook story: `story-puppy-first-year-tl020`

Social story 1080×1920 · `scrapbook-journal` (collage-scrapbook), `photo-editorial` · 1
page; a timeline of five polaroid-like items along a paw-print trail (an SVG). Palette:
`S` `cutout-drop` + `tape` on twos, `T` `text-pop`, `P` `polaroid` develop, `R` the trail's
parts. Loop: `line-boil` on the doodles.

| ms                        | Element                                                    | Effect                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0                         | Doodles layer (SVG, full page)                             | `fade` 400, then `line-boil` loop (10 fps)                                                                                                             |
| 0                         | Title "Biscuit’s first year"                               | `text-pop` by word 600                                                                                                                                 |
| 350                       | Subtitle                                                   | `rise` 320                                                                                                                                             |
| 600                       | Paw trail (SVG, inlined: ≥ 5 similar small parts)          | `parts-reveal` as `stamp`s in path order, 90 apart: a trail walks down the page                                                                        |
| as the trail reaches each | Items 1–5 (card + photo + tape + date), 700 apart from 700 | card `cutout-drop` 500 (tilt seeded ±3°); photo `polaroid` develop 1200 inside it; tape (the parallelogram accent) `tape` slap +200; date `stamp` +200 |
| +300 after each item      | Captions "Home at last." …                                 | `rise` 320                                                                                                                                             |
| ≈4200                     | sequence ends                                              | page time 4200 + reading (31 words: 7.75 s, capped 8 s) = 12.2 s (< 15 s story limit) + 1.0 s hold                                                     |

### 8.9 Art Deco invitation: `invitation-jet-deau-leman-gala-g1977`

Invitation 1000×1400 · `art-deco` · looks `geometric`, `frame-layout`. A symmetric
composition: two concentric circles, a fan of 13 rays, five nested ellipses, 5 + 5
vertical rules, triple horizontal rules, a row of nine small triangles. Palette: `S`
`fan-reveal`, `T` `track-in`, gold `sheen` once. Intro budget 2.5 s.

| ms        | Element                                          | Effect                                                                                                        |
| --------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 0         | Large circle (720), then small circle (500) +150 | `iris` from their centres 900 (a sunrise)                                                                     |
| 100       | Vertical rules, left and right sets              | `draw-on` top to bottom 600, mirrored pairs from the outside in, 50 apart                                     |
| 200       | Triple horizontal rules (top and middle)         | `draw-on` from the centre outwards (split), 500                                                               |
| 400       | Fan of 13 triangles                              | `fan-reveal`: the centre ray first, then 6 mirrored pairs 70 apart, each grows from its base 500 (ends ≈1320) |
| 600       | Five nested ellipses                             | `draw-on` from the innermost outwards, 80 apart, 500                                                          |
| 900       | Nine small triangles                             | `scale-in` from the centre outwards, mirrored, 40 apart                                                       |
| 1100      | Label "FONDATION RIVES D’ARGENT"                 | `track-in` 900                                                                                                |
| 1300      | Title "LE SOUFFLE / DU LÉMAN"                    | `text-rise` by line 800; at 2100 a gold `sheen` 900 across it                                                 |
| 1600–2000 | Subtitle, date, location, details, purpose line  | `rise` 320, 80 apart                                                                                          |
| 2100      | RSVP panel (rounded card) and its text           | `fade` 400 (ends 2500)                                                                                        |

GIF and MP4 export: 3.0 s with a 0.5 s hold.

### 8.10 Meme tier list post (planned template): fixture `social-post-tier-list` (test-built)

Social post 1080×1350 · `meme` (sub-style image macro and round-face stickers) · format
tier list. The fixture: a title text ("Office snacks, ranked") at the top; five rows, each
a group with role `item` holding a label shape with text S, A, B, C, D and a band; eight
cut-out pictures (stickers) placed in the rows (2 in S, 2 in A, 1 in B, 1 in C, 2 in D);
a caption text at the bottom ("fight me"). Palette: `S` `tier-drop`, `T` `caption-slam`,
loops `wiggle`.

| ms   | Element                                  | Effect                                                               |
| ---- | ---------------------------------------- | -------------------------------------------------------------------- |
| 0    | Title                                    | `caption-slam` (140 % → 100 % in 120 ms) with a 4-frame page `shake` |
| 300  | Row labels S, A, B, C, D and their bands | `block-slam` from the left, 80 apart                                 |
| 800  | Stickers, best row first                 | `tier-drop` 140 apart, each lands with a squash on twos (ends ≈2000) |
| 1900 | The last D sticker                       | lands with a page `shake` and then `wiggle` loop (the joke)          |
| 2200 | Caption "fight me"                       | `caption-slam`, no shake (one shake per beat)                        |
| 2500 | —                                        | still, except the wiggle; MP4 and GIF 4.0 s                          |

---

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
   (`packages/templates/scripts/validate-rules.mjs`); a camera move into `PageCamera.move`
   (the same three places).
3. `effects/<id>.ts` exports a `MotionEffect` and `effects/index.ts` lists it:
   - `keyframes(ctx)`: frames relative to the element at rest; a property missing at 0
     or 1 is at rest there (as CSS reads `from`/`to`); give both ends of a clip. The
     easing applies to each segment unless `curve` (the whole run, motion paths);
   - or `sample(p, ctx)` for procedural motion: `p` is already eased; pure (`ctx.seed`,
     `random.ts`, never the clock or `Math.random`); the browser plays it sampled at 60 fps;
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
over it (`pieceParts`). Lengths along a path leave out the jumps between pieces
(`pathPoints`, as the browser's `getPointAtLength`; arcs, `A`, are followed along the
ellipse, 9.36), so a route's follower and synced nodes keep the same pace. A piece that
starts with a relative move keeps the whole outline as one.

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
| `eraser-wipe`   | a clip with the eraser's rounded strokes sweeps from the left while a smudge (opacity) clears (`glide`, 800)                                                                                                | wipe (listed) |
| `grid-push`     | six columns rise into place one after another, 60 ms apart (`settle`, 800)                                                                                                                                  | push (listed) |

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
(`localStorage['gladoffice-motion-paused']`, ignored where storage is blocked).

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
| `blinds`          | `slats` 8, `axis` horizontal / vertical, `stagger` 40, `reveal`, 900     | one polygon clip of all slats                                                                                                                                                                     | fade    | wipe, lossy                  |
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

### 9.10 Batch 2 as built: charts, orders, particles, morph, transitions (2026-10-22)

On the engine of 9.6 with the parts and pieces of 9.7 and 9.8.

**New frame fields** (`frame.ts`, the player's `css()`, `frameCss`): `rx` and `ry`
(degrees about the x and y axes, drawn as `perspective(pz) rotateX() rotateY()`, `pz` px,
default 1600; on an element the turn is written before its own rotation), `sx` (a factor
on the width alone, beside `sy`) and `pts` (a shape's outline as x y pairs in its 0–100
box). A transition may name its `transform-origin` (`MotionEffect.origin`); the batch-2
transitions clip with `polygon` (nonzero: a union of blocks is joined to a corner by
zero-width bridges).

**Chart parts.** A chart's marks are drawn in groups (`pptx-artboard` `chartSvg`, with
the chart's number of categories): the bars and points of category `i` in
`<g data-para-index="i">` (bars from the bars' extent, points from theirs; radar points
go with the rest), the rest (lines, areas, pie wedges, 3-D faces) in the group numbered
after the categories. Bars carry their baseline as `transform-origin`, points their
centre. `chart-grow` and `bar-race` play on these groups as By Paragraph builds play on
paragraphs (the same `id#i` targets in the player and the sampler), all in the effect's
own group (`chart-parts.ts` `partTimes`; `Step.chartPart` marks the later ones, so the
Animations pane lists the effect once, and the Animate panel previews on the parts). The
chart's frame, axes, gridlines, labels and legend never hide. Effects read the chart as
`ctx.chart` (type, categories, first series) and their part as `ctx.part`.

**Outline.** `shape-morph` moves an `outline` part: ShapeBody's main path
(`[data-shape-d]`), whose CSS `d` the player sets (Chromium and Firefox; WebKit shows the
end). The source and the element's own outline (`ctx.route`) are resampled to 96 points.

**Pieces.** Confetti and `fall-loop` are pieces (9.8) with looks of their own: `paper`,
`leaf`, `petal` and `bubble` (a ring) beside `dot` and `spark`; at most 64 a step.
Falling sprites fade in at the top of the box and out at its bottom, so they stay inside
it without a clip. Colours come from `colors`, hex only (anything else: the defaults).

**Orders.** `gridRipple(boxes, { from, step, rtl })` and `chained(offsets)` (`orders.ts`).

**PowerPoint.** `chart-grow` is PowerPoint's chart build by category: the background
step (`a:chart seriesIdx="-3" categoryIdx="-3" bldStep="gridLegend"`), then one step per
category 60 ms after the one before (`seriesIdx="-4"`, `bldStep="category"`), columns and
areas wiping up, bars and lines from the left, pie wedges fading; one `p:bldGraphic` with
`a:bldChart bld="category"` instead of `p:bldP` (pptx-engine `SlideAnimation.chart`,
written and read back; import makes the build one `chart-grow` again, its `stagger` from the categories' delays, and a save that adds a chart build rewrites the slide's timing so the build list gets its `p:bldGraphic`). Transitions: 2.11. `card-flip` is Grow & Turn, `progress-fill` a
wipe from the left, `breeze` a teeter; `bar-race`, confetti, `fall-loop`, `twinkle` and
`shape-morph` are left out and listed. None of the new PowerPoint output has been opened in
PowerPoint yet (9.4); the OOXML schema check passes.

Acceptance (`animation/batch2.test.ts`, pptx-artboard `motion.test.ts` and
`chart.test.ts`, E2E `motion.spec.ts`): `chart-grow raises each category's marks from the
baseline, 60 ms apart`, `chart-grow draws lines from the left and pops each point as the
line passes`, `chart-grow sweeps a pie clockwise`, `the chart SVG groups its marks by
category`, `progress-fill fills a bar along its length and a ring clockwise`, `bar-race
reorders the bars period by period and ends on the chart as drawn`, `grid-ripple delays
items by their grid distance from the start`, `card-flip turns the element in from edge
on`, `confetti bursts seeded pieces that are gone by 2.4 s`, `fall-loop sprites fall
through the box and wrap around every period`, `twinkle and breeze are periodic with a
seeded phase`, `pieces, loops and morphs do not play under reduced motion`, `shape-morph
moves the outline from its source to its own`, `the player sets the outline path from the
morph`, `each new transition reveals the next page and ends at rest`, `3-D transitions turn
in perspective about their edge; exports carry them when used`, `chart-grow writes
PowerPoint's chart build by category`, `native PowerPoint transitions are written with a
fallback and read back`, `the signature transitions export as their nearest PowerPoint
transition and are listed`, `particles, loops, morphs and the bar race are left out and
listed; card flip is Grow & Turn`, `batch 2 plays in the browser as the sampler says` (E2E).

### 9.11 Batch 3, the scroll half: website scroll motion as built (2026-10-22)

The scroll-driven effects of website templates: pinned stages whose parts move in their
own slices of the scroll, backdrops that stay while panels scroll over them, page colours
that follow the section or the scroll, heroes that fade out, numbers bound to the scroll
(depth gauges, clocks, years), tickers, tilting cards and in-page links. Where
this section and the rows of 2.13, 6.4 to 6.7 differ, this section is what is built.

**Scroll coordinates.** Everything is a pure function of two numbers in page px: `v`, the
viewport's top on the page as scrolled, and `vh`, the viewport's height (the window's height
divided by the page's scale). A **window** is two points, each `p + q·vh`, and a step's
progress is `clamp((v − a) / (b − a))`. A band's **passage** (as scroll parallax, 6.3) runs
from 0, its top at the viewport's bottom, to 1, its bottom at the viewport's top: the
point of passage `s` is `top + s·height + (s − 1)·vh`. The band of an element is the
`role: section` element holding its centre (boxes in page px, also for a group's
children), else its own box.

**Pins.** A pinned section stays at the viewport's top for a distance `D = d + dv·vh`
(page px) while the page below it moves down by `D`: the page grows by the sum of its pins,
everything below a pin is placed `D` lower (once, on load and resize), and every point of
a window maps to the page as scrolled (`at(y)`: `y` plus the pins that end above it). A step
inside a pinned section follows the pin's own progress, `clamp((v − at(top)) / D)`, cut
to its slice. A section taller than the viewport pins when its top reaches the viewport's
top too.

**Sticking.** An element that sticks stays at its place on the screen for a window of the
viewport's top: it moves down by `clamp(v − at(a), 0, at(b) − at(a))`, so it keeps up with
the viewport across pins inside that window.

| Id               | On                                               | Params (defaults)                                                        | Built as                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scroll-scrub`   | any element                                      | `of` fade, `from` 0, `to` 0.5 (inside a pin: 1)                          | The entrance or emphasis `of` (its keyframes and parts, with its own easing) played by scroll: its time is the progress over the window from `from` to `to` of the band's passage, or of the pin's progress inside a pinned section. Scrolling back plays it back. An `of` that plays only through the runtime pieces (segments, masks, overlays) scrubs as `fade`. With `of: 'path'` and the animation's `path`, the element rides a path (a diver, a sun's arc). The effect's own parameters are written `of.` and their name (`'of.from': 'bottom'`, 9.24). |
| `pin-scrub`      | a group (a section)                              | `length` 2 (viewports)                                                   | The section pins for `length` viewports (`dv`) while its children's scroll steps play in their slices. A picture sequence (a turning pot, changing skies) is pictures stacked in the section, each a `scroll-scrub` of `fade` in its own slice.                                                                                                                                                                                                                                                                                                                |
| `sticky-stack`   | each card (one element: a group holds its parts) | `gap` 40 (px at 1440 wide, scaled), `scale` 0.96, `dim` 0.08             | The band's cards, in order down the page, each stick `gap × index` below the viewport's top until the band ends (the window from `top − gap·index` for the band's bottom minus the card's bottom), so each next card slides over the one before; while the next one comes from the viewport's bottom to its place, the covered card scales to `scale` and darkens by `dim` (brightness).                                                                                                                                                                       |
| `h-scroll`       | the track: an element wider than the page        | none                                                                     | Its band pins for the track's overflow (`d`, the track's right edge to the page's width less its left margin) and the track slides left by that overflow, one px a px of scroll. A track that fits the page does nothing.                                                                                                                                                                                                                                                                                                                                      |
| `fixed-backdrop` | any element (a picture, a HUD)                   | `span` page / section                                                    | Sticks at its place on the screen while its span (the whole page, or its band) scrolls by: the window from the span's top to its bottom less the element's bottom. A page-wide backdrop sits at the page's top, first in the order, and the sections that should show it (the "windows") have no fill of their own.                                                                                                                                                                                                                                            |
| `scroll-theme`   | a section                                        | `color` (a colour of the template's palette), `blend` false              | Once the section's top passes the viewport's centre, the page's background takes `color` (a 1.1 s change); before the first such section, the page's own. With `blend`, the colour mixes from the one before over the half viewport before the top reaches the centre, by scroll, instead. Sections with a fill of their own keep it; the colour shows where the page shows.                                                                                                                                                                                   |
| `scroll-fade`    | a decoration (9.34)                              | `opacity` 0, `scale` 0.96, `y` −40 (px at 1440 wide, scaled), `over` 0.7 | Fades, shrinks and moves to these values, linearly, over the first `over` viewports of scroll after its band's top passes the viewport's top.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `scroll-value`   | a text with a number or a time (`HH:MM`)         | `from` 0 (or `'05:07'`), `over` section / page                           | The text's first number (years too) or time reads `from` at progress 0 and as written at 1, linearly, written as the text writes it (count up's formatting, 121 values): over the band's passage, the whole page (`v` from 0 to the page's end), or the pin's progress inside a pinned section. A fixed gauge is this and `fixed-backdrop`.                                                                                                                                                                                                                    |
| `marquee`        | a one-line band across the page (loop)           | `speed` 60 (px/s at 1440 wide, scaled), `direction` left / right         | Slides by its own width each period (width ÷ speed), linear, with a copy of itself (a `ghost` piece, 9.8) right behind it, so the band never empties; the page clips it.                                                                                                                                                                                                                                                                                                                                                                                       |
| `hover-tilt`     | a card (hover)                                   | `angle` 4, `sheen` true                                                  | Tilts up to `angle` degrees towards the pointer (in perspective, about its centre; each pointer move turns it), with the sheen band (9.7, Parts) coming a third of the way in; keyboard focus tilts it towards its top edge. 160 ms in, 240 ms out.                                                                                                                                                                                                                                                                                                            |

The scroll effects take the trigger `scroll`, `marquee` takes `loop` and `hover-tilt`
`hover` (the validator). They join `AnimationEffect`, the parser's `EFFECTS`, the
validator's `ANIMATION_EFFECTS` and the catalogue (`animation/data/motion-effects.json`).
None has a PowerPoint form: PowerPoint export writes the elements in their final state and
the notice lists the effect (9.4, "Not kept"). Auto-animate v2 gives `marquee` (the
neo-brutal family's loop) to the page's widest one-line `label`, `brand` or `caption` text
spanning 90 % of the page (6.4); the scroll effects stay hand-set or template-set.

**One clock.** The scroll steps compile into a timeline group of their own (`scrub`, with
the page's `pins`): each is keyframes (`scroll-scrub`'s from its `of`, `scroll-fade`'s,
`sticky-stack`'s cover, `h-scroll`'s slide), a count (`scroll-value`), a stick
(`sticky-stack`, `fixed-backdrop`) or a colour (`scroll-theme`), with its window or its
pin's slice. The browser plays the keyframes as Web Animations whose time the scroll sets,
as scroll parallax does without scroll-driven animations; the math (`scrollMath`:
`at`, a step's progress, a stick, a pin, the theme) is one pure function that the sampler
(`opts.view`: the viewport's top and height in page px) and the runtime share, so a frame at
any scroll position is testable without a browser.

**The runtime module** (`animation/scroll.ts`, `artboardScroll`): self-contained like the
player and serialised with `toString()`, in an exported page only when one of its steps
uses it. On load and resize it measures once (the frame's place, the viewport), grows the
page by its pins and places what is below them lower; on each scroll, one scroll read a
frame, it moves the pinned sections and the sticking elements (`translate`, inline), sets
the scrubbed animations' time, writes counted text and the page's colour. The scroll
reveal (6.1) and scroll parallax measure their places through `at`, so they stay right
below a pin. Without JavaScript and in every static export the page is as designed.

**Reduced motion** (1.5): nothing scrubs, pins, sticks or changes colour; everything shows
as designed and marquees stand still (loops are off; the pause toggle also stops them).
**Static exports** (PDF, PNG, the poster frame, thumbnails) draw the page as designed:
every `scroll-scrub` at its end, a hero not faded, a track at its place, a value as written.

**Editor preview.** The Animate pane previews a scroll effect as a simulated scroll: the
page scrolls from its top at 600 px/s with a viewport of the document's first screen, and
each scrubbed step plays over the time its window takes (a pin's length too); "Preview
page" adds them to the page's sequence. Sticking and pinning need a real viewport and are
not previewed (Present shows them); `scroll-theme` previews as the canvas page fading to its
colour and back. Present (6.9) plays everything, being the export.

**In-page links.** `ElementLink` gains `{ page, element }`: a link to an element (usually a
section) of a page. The HTML export gives the target an `id` (`s-` and its id, characters
other than letters, digits, `-` and `_` as `_`) and the link the `href` `#s-…`, or
`page.html#s-…` on another page; a click scrolls there, smoothly unless the viewer asks
for reduced motion (the page runtime; other scrolling stays instant), and a page opened at
`#s-…` starts there. In a single-file app, a link carrying a screen-arrival transition
jumps to the screen before playing its arrival, without smooth scrolling (9.12).
Present follows them inside the frame, and a
link to another page opens that page at the element. Deck shows, PowerPoint (a link to the
slide) and the other exports go to the page; PDF and PNG write no page links (as before).
The link popover offers the target page's sections. The validator checks that the element
is on the linked page; the parser drops an `element` that is not a string; duplicating a
page or keeping content on another template drops what no longer exists, as for pages.

**Budget.** Measured 2026-10-22, gzip, unminified: the core runtime (player, reduction,
hooks) 6,484 bytes before this batch and 6,689 after (the tilt in the hooks); with batch 2
merged (9.10) 6,893, and with the app half (9.12) 7,008; the scroll module 1,813 bytes;
every piece together 12,456 bytes without the scroll module and 13,790 with it, under the
14 KB budget (14,336 bytes, a test; 546 bytes left; since 2026-11-13 the tests measure the
runtime minified, 9, Budgets). An export without these effects carries none of the module. `hover-tilt` turns
with batch 2's `rx`, `ry` and `pz` (800 px) fields.

**Not built** (TODO.md): pausing a marquee on hover and focus (6.4; the pause toggle stops
it), the sticky nav's shrink (6.4), scroll velocity (nightdrive),
`scroll-theme` tinting fixed chrome and text (it colours the page), an exploded view as one
effect (escapement, millefeuille: a group's parts as `scroll-scrub`s of `path` today),
PDF links to a page or a section, Firefox and WebKit runs of the new E2E.

Acceptance (`animation/scroll.test.ts`, templates `motion-validate.test.ts`, pptx-artboard
`motion.test.ts`, `export/html/html.test.ts`, E2E `motion-scroll.spec.ts`): `a window's
progress is a pure function of the viewport`, `scroll scrub plays its effect over its slice
of the band and back`, `scroll scrub of an effect that needs the pieces scrubs a fade`, `a
pin holds its section for its length and moves the page below`, `steps in a pinned section
follow the pin's progress`, `sticky stack cards stick in turn and the covered card shrinks
and darkens`, `h-scroll pins its band for the track's overflow and slides it`, `a fixed
backdrop stays on the screen across its span and across pins`, `scroll theme takes the
colour of the section at the viewport's centre; blend mixes by scroll`, `scroll fade
fades the hero as it leaves`, `scroll value reads from at the start and as written at the
end`, `a marquee slides by its width each period with a copy behind it`, `hover tilt
turns towards the pointer and its sheen comes in`, `reduced motion and static exports show
the page as designed`, `the scroll module is exported only when a page uses it`,
`the runtime fits the 14 KB budget`, `scroll effects are left out of PowerPoint and listed`,
`scroll effects play only on scroll, marquee only as a loop, hover tilt only on hover`
(validator), `a link to an element is on the linked page` (validator), `an in-page link is
an anchor and its target has the id` (HTML), `website Present scrubs, pins, stacks and
follows in-page links` (E2E).

### 9.12 Batch 3, the app and material half as built (2026-10-22)

The app transitions and the press, `infinite-zoom` and the material signatures of batch 3,
on the engine of 9.6 (the scroll half is a section of its own). Every effect is a pure
function of time and its seed (the element's, or for a transition its id's), ends at the
element or page as designed (static exports draw that), has a 200 ms fade or nothing under
reduced motion, and plays in present mode, the Animate panel's preview and the HTML
export. Where a row of section 2 and this section differ, this section is what is built.

**App transitions** (page transitions, `TransitionEffect`): played on the new page, as the
others are, with Material's emphasized easing `cubic-bezier(0.2, 0, 0, 1)`. A **back**
form reverses the move (an app going back, below).

| Id                    | Params (defaults)     | Built as (forward; back)                                                                                                                                                                                                               | PPTX (listed) |
| --------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `shared-axis`         | `axis` x / y / z, 300 | x: slides in 30 px from the right (y: from below) while it fades in from 30 % of the run; z: grows from 0.8 while it fades in. Back: from the left (y: from above; z: shrinks from 1.1)                                                | push          |
| `container-transform` | 360                   | the page is uncovered from a box (the tapped element on the screen before it; else a card across the middle, inset 38 % 10 %) out to its edges, fading in over the first 30 %. Back: fades in from 0.96                                | zoom          |
| `fade-through`        | 300                   | nothing for the first 30 % (the old screen's fade out), then fades in from 0.92; back the same                                                                                                                                         | fade          |
| `film-burn`           | 900                   | a seeded burn hole (28 points, seeded by the id) spreads from a point off centre, the page burning in over the first 30 %, while the page comes from overexposed and warm (brightness 3, sepia 0.7, saturation 1.6) to its own colours | fade          |

`PageTransition.params` (built here) carries `axis`; the parser drops malformed params, the
validator reports them. The CSS of each played form is generated from the effect's
keyframes (`artboard-tr-shared-axis`, `-y`, `-z`, each with `-back`; `container-
transform-back`); an export carries a batch-3 form only when it plays it, as batch 2's.
`container-transform`'s first frame reads its box from `--ct-t`, `--ct-r`, `--ct-b` and
`--ct-l` (the default box as fallbacks), so an arrival can start it from the tapped element.
`random` never picks a batch-3 transition. The keyframe frame fields `bright`, `gray` and
`sepia` (9.9) are now in the transitions' CSS too.

**Screen arrivals** (exported apps and app Present, 6.8). An exported app is one HTML file
a screen, and a link opens another file, so the transition travels with the link: each
link to another screen of the app gets a query `?tr=<form>&ms=<duration>` (with
`&box=<top>,<right>,<bottom>,<left>`, % of the next screen, for `container-transform`),
written at export time (`animation/arrive.ts`): going to a later screen plays that
screen's transition; going back to an earlier one plays the back form of the transition
of the screen being left (a transition without a back form plays nothing going back, as
a deck's do). A link may carry a transition of its own, which then wins (9.18). The screen's runtime reads the query (Present passes it as `data-arrive`
on the page, `export/html/present.ts` `arriving`, since its frame loads no URL), checks
the form's name, and gives the page (`[data-artboard-page]`, inside the phone's frame,
which stays put) the class `artboard-arrive-<form>` with `--arrive-ms` and the box; the
page's CSS has the class only for the forms its links can bring. Reduced motion: a 200 ms
fade. Websites have no arrivals (9.5, 5).

**Element effects**:

| Id              | Kind     | Params (defaults)                                                                                                                           | Built as                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Reduced | PPTX (listed)          |
| --------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------- |
| `tap-press`     | hover    | `scale` 0.97, 120                                                                                                                           | an interaction on the `hover` trigger that plays on press: pointer down, or Enter or Space while focused, scales the element to `scale` (emphasized easing); release, cancel or leaving plays it back at 2/3 speed. Not on hover or focus                                                                                                                                                                                                                                                                                                                                        | none    | left out               |
| `infinite-zoom` | loop     | `ratio` 3, `fx` 50, `fy` 50 (% of the box), 8000 a period, linear                                                                           | the element scales by `ratio^p` about its focus over each period (a constant speed into it), clipped to its own box (a picture: its picture inside the frame, 2.4); copies of it (a picture's: parts `copy-1` … in its frame; anything else's: `ghost` pieces, 9.8), each `ratio` times smaller than the one before, sit nested at the focus and zoom with it, so at the end of a period the first copy fills the box exactly as the element did at its start and the loop is seamless. On a group of nested pictures the copies are of the group. As `auto` it plays one period | none    | left out               |
| `carve`         | entrance | `angle` 35 (°), `depth` 4, 1400                                                                                                             | fades in over the first 15 % while a raking light comes down from overhead to `angle` above the surface and an emboss of the element's own luminance deepens to `depth`, holds, and then the light goes back up and the relief flattens into the element as designed. Twelve SVG lighting filters per element (`gc-<id>-<frame>`, drawn by MotionParts as the boil's are), stepped through by the frame field `carve`                                                                                                                                                            | fade    | fade                   |
| `drip`          | entrance | `drips` 8, `length` 18 (% of the height), 1400                                                                                              | a clip polygon whose top edge flows down the element (a seeded wavy front) with `drips` seeded fingers of seeded widths running up to `length` ahead of it, `ink` easing, the whole element shown at the end                                                                                                                                                                                                                                                                                                                                                                     | fade    | wipe from the top      |
| `build-up`      | entrance | `stagger` 120, 600 (a course runs 600; a group needs 600 + 120 a further course, else its staggers shrink to fit: auto-animate writes 1000) | the element rises out of its own bottom edge (clipped there) into place, `settle`; on a group, its children are laid in courses: bands by their bottom edges, lowest first, `stagger` apart, each part rising the same way. `courses(boxes)` (`orders.ts`) gives separate elements the same order for whoever writes their delays                                                                                                                                                                                                                                                | fade    | fly in from the bottom |
| `mesh-drift`    | loop     | `amount` 0.12, `hue` 8 (°), 18000 a period                                                                                                  | the element (a picture: its picture inside the frame, 2.4) breathes in to `1 + amount` and back while its centre circles a seeded way round at most as far as the zoom keeps covered, clipped to its own box, and its hue swings ±`hue`; at rest at the start of each period. A gradient mesh, an aurora or a soft ground reads as its colours drifting (the gradient's own stops do not move)                                                                                                                                                                                   | none    | left out               |
| `film-burn`     | entrance | 1200                                                                                                                                        | the element comes from overexposed and warm to its own colours, fading in over the first 30 %, while a warm light leak (an overlay, screen-blended, from a seeded side) blooms over it and fades                                                                                                                                                                                                                                                                                                                                                                                 | fade    | fade                   |

`tap-press`, `infinite-zoom`, `carve`, `drip`, `build-up`, `mesh-drift` and `film-burn`
join `AnimationEffect`, the parser's `EFFECTS`, the validator's `ANIMATION_EFFECTS` and the
catalogue (`animation/data/motion-effects.json`, `infinite-zoom` added); `tap-press` plays
only on `hover`, `mesh-drift` only on `loop` (the validator). New frame field: `carve`
(the lighting filter's frame; −1 none). New runtime: the pieces' segments take `co`
(courses: a group's parts grouped by their bottom edges, lowest first), the hooks bind
`tap-press` to presses, the page runtime plays arrivals.

**Families** (for auto-animate's tables, which this batch does not edit): `carve`
wood-metal-craft, ephemera (letterpress, blind emboss), relief-print, architecture;
`drip` tile-glass-ceramic (glaze), expressive, dark-gothic, oil-paint, neo-brutal; `build-up`
architecture, constructivist, swiss, neo-brutal, toy-clay; `mesh-drift` vector-flat
(gradient mesh), interface-ui (Frutiger Aero), atmosphere, digital-neon; `film-burn`
photo-film, photo-cinematic, collage-scrapbook; `infinite-zoom` surreal-dream, generative,
photo-aerial, photo-cinematic; the app transitions and `tap-press` every family's apps
(interface-ui first).

**Not built**: the modal sheet (6.8); `container-transform`'s corner radius; the old screen
in arrivals (the new one is drawn alone, as in decks); `shared-axis` `z` as PowerPoint's
zoom (all axes push); PowerPoint's own versions of any of these (9.4).

Acceptance (`animation/batch3-app.test.ts`, `animation/hooks.test.ts`,
`export/html/html.test.ts`, pptx-artboard `motion.test.ts`, templates
`motion-validate.test.ts`): `shared-axis slides in on its axis and fades in from 30 %`,
`shared-axis z grows in; back forms reverse the move`, `fade-through waits 30 %, then
fades in from 0.92`, `container-transform grows from its box; the CSS reads the box from
variables`, `the app transitions and film-burn end at rest`, `an export carries a batch-3
transition only when it plays it`, `a transition's params pick its played form`,
`arrivals: forward plays the next screen's transition, back the left screen's back form`,
`container-transform arrivals start from the tapped element's box`, `an exported app plays
its arrival and Present passes it`, `tap-press presses on pointer down and Enter, not on
hover`, `infinite-zoom loops seamlessly through nested copies`, `carve's last filter frame
leaves the element as it is`, `drip reveals from the top with drips ahead and ends
whole`, `build-up rises out of its bottom edge; courses go bottom first`, `mesh-drift is at
rest at the start of each period and never shows an edge`, `film-burn burns in with a
light leak`, `the reduced form of every new entrance is a 200 ms fade; loops and the press
are off`, `the new effects and transitions export as their nearest PowerPoint form and are
listed`, `tap-press plays only on hover and mesh-drift only on loop` (validator),
`transition params survive the parser; malformed ones are dropped`, `the runtime fits the
14 KB budget`.

### 9.13 Gallery effects as built (2026-10-22)

Owner request, 2026-10-22: non-scroll effects for website templates, built so that slides,
posters, social posts and videos use them too. The scroll-driven ones (`scroll-scrub`,
`pin-scrub`, `sticky-stack`, `h-scroll`, `fixed-backdrop`, `scroll-theme`, `scroll-fade`,
`scroll-value`, `marquee`, `hover-tilt`) are another piece of work. Each effect below takes
its timings, curves and feel from a reference website (named per row) and is built on
the engine of 9.6 with the parts and pieces of 9.7 to 9.10: deterministic and seeded by the
element's id, a 200 ms fade under reduced motion (loops and emphases: off), static exports
at the element as designed, played by present mode, the editor's preview and the HTML
export, and written to PowerPoint as its nearest preset with the loss in the export notice.

**What the engine gained** (each general, not a special case):

- **Members.** An effect on a group may play on the group's children
  (`MotionEffect.members(ctx)`, `ctx.kids`: each child's box relative to the group, its
  type, its stroke's length and colour). Each child plays its part as a step of its own (its
  effect, parameters, start and run), placed in the group's sequence by start time
  (`Step.member`); the Animations pane lists the effect once, the Animate panel previews it
  on the children, and the group itself only appears. A child's part sees the child alone,
  so a nested group moves as one. PowerPoint gets the group's preset on every child, as
  before.
- **Frame field `skew`:** a shear `[x, y]` in degrees, drawn after the element's own
  rotation (and after a 3-D turn), in the player's `transform`.
- **Piece look `ring`:** a circle outline of `line` px in `color` (the bubble's outline at
  any width).
- **Drag** (`MotionEffect.drag`, `Step.drag`): on an exported website the viewer drags the
  effect's state with the pointer or the arrow keys (`slider-reveal`). The drag module
  (`animation/drag.ts`, `artboardDrag`) is self-contained like the scroll module and in an
  exported page only when one of its steps is draggable (`dragNeeded`).

**Orders.** `radialStagger(boxes, { origin, spread, jitter, seed, rtl })` (`orders.ts`)
gives each item a delay by the straight distance of its centre from a seed point (a named
point of the items' bounds: `centre`, `start`, `end`, a corner or an edge; "x,y" in % of the
bounds; or a point in px), scaled so the farthest starts `spread` ms after the nearest, plus
a seeded jitter of up to `jitter` ms; `gridRipple` stays for grid distance. The
`radial-stagger` effect plays this order on a group.

| Effect · source                                                   | Kind              | Params (defaults)                                                                                                                                           | Built as                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Reduced | PowerPoint (notice) |
| ----------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------- |
| `radial-stagger` · apiary, qubit                                  | entrance (group)  | `origin` centre (a named point, "x,y" %, or a child's id), `rate` 0.85 ms a px, `spread` (ms, overrides `rate`), `jitter` 70, `of` its own pop, `dir`, 1400 | members: each child plays `of` (default: apiary's cell, from 55 % with `overshoot`, its fade done at 75 %), delayed by its distance from the origin at `rate` (qubit's 0.85 ms a px) plus a seeded jitter (apiary's 0–70 ms), fitted so the last child ends with the effect (a child runs at least 60 % of it); `dir` is the child effect's `from` (a wipe's side)                                                                                                                                 | fade    | zoom                |
| `ripple-ring` · qubit, temblor, fresnel, benthica                 | emphasis, loop    | `rings` 3, `gap` 160, `radius` 3 × the element's half size (at least 60 px), `line` 2, `color` the text colour, `x` 50, `y` 50 (% of the box), 1800         | pieces: `rings` rings from the point, `gap` ms apart, each growing from 6 % to `radius` while it fades from 0.95 to none, on benthica's `cubic-bezier(.18,.9,.32,1)`; as a loop, once a period (fresnel's foghorn: `rings` 1, a long period)                                                                                                                                                                                                                                                       | none    | left out            |
| `quake` · temblor                                                 | emphasis          | `amount` 14 px (scaled with the page), `page` off, `lag` 15 %, 2400                                                                                         | temblor's two bands: a P buzz (9.5 and 11.2 Hz, 12 % of `amount`, attack 0.1 s, decay 0.2 of the run), then after `lag` the S sway (2.3 and 3.15 Hz, `amount`, with a 1.65 Hz turn of 0.09° a px), attack 0.28 s and a decay that dies by the end; seeded phase; `page` shakes the page instead of the element                                                                                                                                                                                     | none    | teeter              |
| `needle-sweep` · shortwave, nordlys                               | entrance, loop    | `from` −120 (degrees from its drawn angle), `pivot` bottom (an edge, centre or "x,y" %), `damping` 0.35, 1600; loop: `quiver` 0.6                           | the needle (drawn at its value) turns from `from` to its angle about `pivot` on a closed-form spring of `damping` fitted to the run (shortwave's meter: about a third past the value, then settling); as a loop, nordlys's slow quiver of ±`quiver`° (`glide`)                                                                                                                                                                                                                                     | fade    | fade                |
| `neon-strike` · nightmarket, nightdrive, quarterworld, palimpsest | entrance          | `split` grapheme (text; a whole element otherwise), `dying` on, `glow` 10, 1600                                                                             | each letter strikes in nightmarket's stepped pattern (620 ms: 0, .85, .06, .6, .03, 1, .35, 1, its moments and depths seeded ±20 %), letters 120–260 ms apart (seeded, fitted to the run); one seeded letter (`dying`) gutters twice more after it is lit (.07 held, then .4); the glow steps with the light and dies with the last step; at most three flashes a second for any letter                                                                                                            | fade    | fade                |
| `skew-settle` · velodrome                                         | entrance          | `from` bottom / left / right, `skew` 2.4 (bottom) or 18 (sides), `distance` 48 px (bottom) or 9 % of the page width (sides), 950                            | velodrome's banked landing: from `distance` away and sheared by `skew` (skewY rising; skewX against the travel from a side) to rest on `cubic-bezier(.2,1.4,.3,1)`, so it kicks past level; the fade is done by 53 %                                                                                                                                                                                                                                                                               | fade    | fly in from `from`  |
| `deal` · legerdemain                                              | entrance (group)  | `origin` centre (as `radial-stagger`), `stagger` 40, `turn` 1.4, 1200                                                                                       | members: every child waits squared on the stack (its centre at the origin, its own turn undone, a seeded `turn`° of jitter) and is dealt to its place in order, `stagger` apart, on legerdemain's deal curve `cubic-bezier(.34,.04,.14,1)` (the run shrinks so the last lands at the end); a lone element is dealt from below the page's centre                                                                                                                                                    | fade    | fly in from bottom  |
| `explode` · millefeuille, escapement, facet                       | entrance (group)  | `axis` the group's long side (x, y or `radial`), `gather` 0, `lift` 10, `callouts` on, 1800                                                                 | members: the parts (children that are not lines or text) start gathered on the group's centre along `axis` (`gather` of their distance kept) and spread to their places in overlapping windows (escapement's: each 56 % of the part phase, 8 % apart, nearest first, `glide`), lifted on the way; with `callouts`, once the parts are 80 % settled each leader line draws on (`draw-on`) and its nearest label fades in with it, 60 ms apart; with `callouts` off, lines and text stay as they are | fade    | zoom                |
| `callout-draw` · escapement                                       | entrance (group)  | 900                                                                                                                                                         | members: the callouts of `explode` alone: each line draws on, the label nearest it fades in with it, top to bottom, 60 ms apart                                                                                                                                                                                                                                                                                                                                                                    | fade    | wipe from left      |
| `inscribe` · arcanum, ephemeris                                   | entrance (group)  | `rate` 0.9 ms a px, `overlap` 0.45, `nib` on, 2000                                                                                                          | members: arcanum's Inscriber: each stroked child draws on (`draw-on`, `glide`) for `clamp(length × rate, 150, 900)` ms, the next starting when it is `1 − overlap` done; text writes in (a wipe from its start, 26 ms a letter, 150–900 ms) and other children fade in (320 ms) at their turn in document order; the whole is fitted to the run; with `nib` a dot of the stroke's colour rides each stroke's head; a lone element draws on with the nib                                            | fade    | wipe from left      |
| `pendulum` · kinetik                                              | entrance, loop    | `angle` 18 (seeded side), `period` 1400, `pivot` top, 4000; loop: `swing` 6                                                                                 | a damped swing about `pivot`: `angle · e^(−t/τ) · cos(2πt/period)`, τ fitted so it is at rest at the end (kinetik's damped joints, closed form); as a loop a steady swing of ±`swing`° once a run, seeded phase; a group's children with their own pendulums swing inside it                                                                                                                                                                                                                       | fade    | teeter              |
| `fire-flicker` · forge                                            | loop              | `amount` 0.12, `glow` 10, 6000                                                                                                                              | forge's firelight: a seeded periodic fbm (three octaves at 1.65, 3.5 and 7.1 cycles a second, rounded to whole cycles a period) drives brightness (±`amount`/2) and a glow in the element's colour (0.32 to 0.74 of `glow` px)                                                                                                                                                                                                                                                                     | none    | left out            |
| `lamp-flicker` · arcanum, sillage                                 | loop              | `depth` 0.45, 7400                                                                                                                                          | arcanum's flicker walk: opacity eases between seeded levels of 0.91–1 every 200–400 ms (sillage's candle), with one or two seeded gutters a period that dip by `depth` for 300 ms                                                                                                                                                                                                                                                                                                                  | none    | left out            |
| `letters-converge` · luthier                                      | entrance          | `spread` 0.16 (em a letter from the centre), stagger 45, 1800                                                                                               | graphemes start spread out from the text's centre (luthier's `(i − centre) × 0.16 em`, as a share of each letter's width) and close up while fading in, `cubic-bezier(.19,1,.22,1)`, in reading order; a line of text keeps its centre; several lines spread as one line                                                                                                                                                                                                                           | fade    | fade                |
| `slider-reveal` · vitrail, palimpsest                             | entrance (+ drag) | `from` left, `at` 50, `color` #ffffff, 2400                                                                                                                 | on the "after" picture over the "before" one: it is uncovered from `from` to `at` % (`settle`), holds, then uncovers fully; a handle (vitrail's 3 px divider with a round grip, `color`) rides the edge and fades at the end; on an exported website the viewer drags the divider (pointer, or arrow keys and Home/End when focused); dragging stops a sweep                                                                                                                                       | fade    | wipe from `from`    |
| `row-build` · jacquard                                            | entrance          | `row` 8 px (scaled with the page), `from` top, 700                                                                                                          | jacquard's weave-in: the element is uncovered row by row at a constant rate, each row painted hard (a clip in `steps(rows)`)                                                                                                                                                                                                                                                                                                                                                                       | fade    | wipe from `from`    |

**Budget.** Measured 2026-10-22 on the integration of the gallery effects with batch 3,
gzip, unminified: the core runtime (player, reduction, hooks) 7,075 bytes (the shear in the
player); every piece together 12,524 bytes without the scroll module and 13,857 with it,
under the 14 KB budget (14,336 bytes). The drag module is 927 bytes on its own (a test keeps
it under 1 KB); left in the hooks it took the runtime to 14,415.

**Covered by what exists.** `grid-reveal` (grafik's column guides growing down, 22 ms
apart) is the guides as a group of thin shapes with `radial-stagger` (`origin` left, `of`
`wipe`, `dir` top, `spread` 240, `jitter` 0, 540); nothing new is built for it.

**Not built** (beyond this list): the sites' scroll and pointer couplings (quake on scroll,
pendulum pushed by the pointer or the scroll, palimpsest's wavelength control); temblor's
travelling P and S fronts as map rings (two `ripple-ring`s with `rings` 1 do); the deal's
flip face up (`card-flip` on the children after the deal does); an `<img>` SVG drawn path by
path (`inscribe` draws shapes and lines; an inline picture plays whole, 9.9).

Acceptance (`animation/gallery.test.ts`, pptx-artboard `motion.test.ts`, templates
`motion-validate.test.ts`, E2E `motion.spec.ts`): `radial-stagger delays children by their
distance from the origin with a seeded jitter`, `an effect on a group plays on its children
and is listed once`, `ripple rings grow from the point and fade, gap ms apart`, `quake
attacks and decays to rest; the page variant shakes the page`, `the needle springs past its
value and settles about its pivot`, `neon strike flickers each letter in steps and ends lit`,
`no gallery effect flashes more than three times a second`, `skew-settle shears and kicks
past level before resting`, `deal waits on the stack and deals each child in turn`, `explode
spreads the parts, then draws the callouts`, `inscribe draws stroke after stroke with a nib`,
`the pendulum swing decays to rest; as a loop it repeats`, `the flicker loops are periodic`,
`letters converge on the text's centre`, `slider-reveal uncovers to its split, holds and ends
whole; the handle rides the edge`, `row-build uncovers in hard rows`, `the gallery effects
fade under reduced motion and are listed in the PowerPoint notice`, `an exported compare can
be dragged` (E2E), `the gallery effects play in the browser as the sampler says` (E2E).

### 9.14 Batch 4 as built: shader backgrounds, turntable, variable axes (2026-10-22)

On the engine of 9.6 with the pieces of 9.9. Where 2.14 and this section differ, this
section is what is built. Owner's brief (2026-10-22): WebGL rather than WebGPU, a faux 3-D
card rather than a GLB model, and the two variable-font effects, which needed the text
axes of docs/spec/fonts.md first.

**New frame fields** (`frame.ts`): `ph`, the phase (0–1) of a loop the runtime draws
itself (a shader's frame, the lens's place), at rest 0; `ax`, how far a text's axes have
moved from an effect's `from` to the text's own (0–1), at rest 1. The player's CSS
ignores both (their pieces draw them); the sampler reports them, so the video frame
renderer knows which frame to draw.

#### `shader-bg`

A loop on a shape (a full-bleed rectangle in practice): the shape's box shows a small
fragment shader. Only our own presets run; a document names a preset, never shader code.

| Param       | Default  | Meaning                                                                                                           |
| ----------- | -------- | ----------------------------------------------------------------------------------------------------------------- |
| `preset`    | `aurora` | one of the ten presets below (an unknown name plays `aurora`; the validator reports it)                           |
| `colors`    | preset's | up to four hex colours, comma separated, in the preset's roles; a missing or malformed one takes the preset's own |
| `speed`     | 1        | how far the field travels in one period (0.25–4); the loop stays seamless at any speed                            |
| `intensity` | 0.6      | how strongly the effect shows over its base colours (0–1)                                                         |
| `still`     | 0        | ms into the loop drawn by static exports and shown before the loop starts (so the loop starts without a jump)     |

The element's `duration` is the period (default 20 000 ms). Every preset is periodic in
it: time enters the shader only as the phase `φ = ((still + t) / duration) mod 1`, through
points that travel a circle once a period in the noise domain (radius × `speed`) or
through whole harmonics of `φ`, so `frame(t) = frame(t mod duration)` and video export is
exact. A seed moves the noise domain, nothing else is random: it comes from the element's
id rather than the document's seed (1.7), so the canvas, the exports and the player draw
the same frame without knowing the document.

| Preset          | Colours (roles, defaults)                                                 | Looks like                                                                                                                       |
| --------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `aurora`        | sky `#0b1626`, core `#5cf0a6`, fringe `#d96bc8`, horizon `#1d3b4f`        | two curtains of noise-warped rays over a night sky, green core and magenta fringe, few stars                                     |
| `mesh-gradient` | four blobs `#6d5dfc`, `#22c3e6`, `#ff7ab6`, `#ffd27a`                     | four soft colour fields drifting round each other, gently warped                                                                 |
| `flow-field`    | ground `#0e1a2b`, lines `#e8f1f8`, tone `#3a6ea5`                         | the flow lines of a stream function (wind, water) drifting as the field turns                                                    |
| `film-grain`    | dark `#2b2622`, light `#8a7a68`                                           | a soft two-tone gradient with a vignette and grain re-drawn 12 times a second                                                    |
| `liquid-chrome` | dark `#1b1d22`, mid `#8c93a3`, highlight `#ffffff`, tint `#b9c7ff`        | a warped metal surface reflecting studio bands, with a moving specular highlight                                                 |
| `noise-clouds`  | sky top `#5b8fd6`, sky bottom `#bcd7f2`, cloud `#ffffff`, shade `#9fb1c8` | fbm clouds drifting over a sky gradient (`intensity`: more cloud)                                                                |
| `sunset-bands`  | top `#2d1b4e`, upper `#c2416b`, lower `#f28c48`, bottom `#ffd27a`         | a posterised sunset in soft bands that ripple, with a striped retro sun                                                          |
| `starfield`     | space `#05070f`, nebula `#2a2f6b`, stars `#ffffff`                        | three layers of stars circling at their own depth and twinkling, over a faint nebula                                             |
| `caustics`      | deep `#04314a`, light `#bff6ff`, shallow `#0a7c99`                        | light caustics on a pool floor, the light blended in at under half strength by default (it was added at full, 2026-10-22 review) |
| `plasma-soft`   | four pastels `#ffd1dc`, `#c9b6ff`, `#a8e6ff`, `#fff3b0`                   | a slow, soft plasma of sines between the four colours                                                                            |

Every preset also has a **designed gradient** of its colours (a `GradientFill`,
`shader-presets.ts` `presetGradient`): what shows where no frame can be drawn.

**Live** (`shader.ts`, `artboardShader`, a runtime piece of its own): the pieces (9.9)
put a canvas over the shape's box (clipped to its outline when it is not a rectangle),
compile the preset's source once per canvas, and draw a frame for the step's clock: the
clock is a Web Animation on the canvas with the step's timing, so the player's pause,
seek, cancel and the website's pause toggle (1.5) stop or move the shader as they do
every other loop. It draws at most 30 frames a second, at the box's size times the
device pixel ratio capped at 2 (and at most 2048 px on the long side), skips frames while
the canvas is off screen (an IntersectionObserver) or the tab is hidden, and stops when
its step is cancelled. WebGL 1 only (every browser we support has it). No WebGL, a shader
that does not compile, or a lost context: no canvas, and the static state below shows.

**Static state** (1.6; `shader-still.ts`): the shape draws its preset's designed gradient
and over it, clipped to its outline, the **still frame**: the shader at `still` ms,
rendered once in the browser into a JPEG (`canvas.toDataURL`, one shared offscreen WebGL
canvas, at the box's size up to 2048 px on the long side in steps of 128 px, cached per
preset, parameters, seed and size). It is synchronous, so every renderer of the page has
it at once: the canvas, thumbnails, PNG, JPEG and PDF (which render the page's DOM). Where
WebGL is missing the gradient alone shows: never a blank shape.

- **PPTX:** `withShaderStills(doc)` gives the export a copy whose shader shapes carry the
  still frame as their picture fill (`fillImage`, stretched) over the designed gradient
  (`fill`); without WebGL, the gradient alone. The loop itself is left out and listed.
- **HTML export:** the markup drops the still (`image[data-shader-still]`) and keeps the
  gradient; the page carries the shader runtime only when one of its pages uses it, as
  the material mask engine (9.9). Under reduced motion, without WebGL or JavaScript, the
  gradient shows.
- **Reduced motion and off:** loops do not play (1.5), so the static state shows: the
  still frame (it is not motion), or the gradient.
- **Video** (later): the frame renderer draws `artboardShader().still(plan, w, h, t)` at
  the sampler's `ph`.

**On a picture** (2026-10-22): `shader-bg` also runs on an image. The
shader draws live over the picture's box exactly as on a shape, and at rest (static
exports, thumbnails, reduced motion, no WebGL, PowerPoint) the element is the picture
itself: no gradient and no still frame of the preset's, so a template can ship a captured
frame (a sky) as what every static export shows. The validator allows
`shader-bg` on shapes and images. Acceptance (`motion-validate.test.ts`): `shader-bg is a
loop on shapes and pictures with a known preset; axis effects are on text`.

#### `turntable-3d`

A loop (period `duration`, default 6000 ms): the element swings about its vertical axis
to ±`angle` (18°) in perspective (four times its larger side), tilting by up to `tilt`
(4°) at the swing's ends, and is a little brighter turned towards the light (±6 %). A
light glint (a `glint` part, MotionParts, like the sheen) crosses it against the turn and
is brightest at the swing's ends; `glint: false` leaves it out. On a picture the glint and
the sheen are masked by the picture's own alpha, placed as the picture is drawn, so a
cut-out's empty corners stay unlit (a flipped picture keeps its box; 2026-10-22 review).
It starts and ends each
period at rest, so the static state is the element as designed and the loop starts
without a jump; the direction of the first swing comes from the seed. Reduced: none.
PPTX: left out, listed. Video: exact.

The other reading, a turntable of N frames (a product photographed every 360/N°), is not
built: it needs frame sets in the image library and a sprite element; the card covers
the templates' product shots and posters now.

#### `axis-morph`

An entrance on a text box: the text's weight, width (`fontStretch`) and other axes
(`fontVariation`) move from `from` to the box's own while it fades in (the first 35 %);
`reveal`, 1200 ms. `from` lists axes by tag: `"wght 200, wdth 75"` (default), or
`"opsz 9"` for an optical size; `wght` is the weight (1–1000), `wdth` the width
(50–200 %), any other four-letter tag a variation axis, which moves only when the box sets
it (its end must be a value the box names). Played as a loop it breathes from the text's
own to `from` and back once a period (`glide`), resting at the text's own.

Built as a style move of the pieces (9.9, `sty` with `p: 'axes'`): the text's root node
plays `font-weight`, `font-stretch` and `font-variation-settings` from `from` to its own
computed values; runs that set their own weight or width keep them. The keyframes come from
the lens module (`lens.ts`, `axes`), so a page with an axis morph carries it as a page with
a lens does and the base runtime stays within its budget. A width moves only
inside the width range the family is hosted with (docs/spec/fonts.md). Reduced: fade.
PPTX: fade, listed. Static exports draw the text as designed, which is where the effect
ends.

#### `axis-lens`

A hover effect on a text box (websites and apps), as glyphaus's hero: each grapheme's
weight, width and axes swell towards `axes` (default `"wght 900, wdth 125"`) by a Gaussian
of its distance from the lens (`radius` 0.14 of the box's width), it rises by up to `lift`
(0.04 em) and, with `color` (a hex colour), takes that colour near the centre. The pointer
moves the lens, which eases after it (18 % of the way a frame) and fades out when the
pointer leaves; keyboard focus puts it on the box's centre. With the `loop` trigger the
lens drifts by itself on a seeded Lissajous path, one circuit a period (default 8000 ms),
fading in over its first 600 ms: a pure function of time and seed, so it seeks and
exports to video.

Built as its own runtime piece (`lens.ts`, `artboardLens`): the graphemes are wrapped in
inline spans for the run (the element's own text nodes are put back afterwards, as 9.9's
segments are), their centres measured once when it starts (no layout reads while it
plays; the swelling letters do reflow the line, which is the look). Texts over 160
graphemes do not get a lens. Reduced: none. PPTX: left out, listed. Static: the text as
designed. The validator allows `axis-lens` with `hover` or `loop` only, and both axis
effects on text only.

**Runtime and budgets** (1.8). The base runtime (player, reduction, hooks, pieces, mask
engine, segmenter) grows only by the glue that hands steps to the two new pieces;
the shader runtime and the lens are separate sources an export includes only when a page
uses them (`piecesNeeded` → `gl`, `lens`). Tests hold the shader runtime and the lens
under 3 KB gzip each and each preset's fragment source under 2 KB. Measured from source
(2026-10-22, gzip, unminified): the base runtime grew from 11.8 KB to 12.3 KB (the
pieces' axes move and the glue; budget 14 KB); the shader runtime is 2.4 KB and the lens
2.3 KB, each carried only by pages that use it, plus each used preset's source in the
page's timeline. Integrated with batch 3, the gallery effects (9.13) and the scroll module,
the axes move went into the lens module (the base with every piece and the scroll module
was 14,343 bytes, over the 14,336 budget): the core runtime is 7,120 bytes, every piece
together 12,693 without the scroll module and 14,031 with it; the lens is 2,623 bytes, the
shader runtime 2,433. With the motion review's fixes merged (the segmenter and the pieces grew), 14,180 bytes with the scroll module (156 left). With the second review pass (2026-10-22: the cursor trail moved to its own module, `trail.ts`; playAuto's promise, waiting entrances, ghost copies, page-px stroke lengths, the parallax re-stacking and the `linear()` fallback added), 14,126 bytes (210 left). The app's initial JS is unchanged: all of it is in the lazy editor and
the export.

**Registered** in `AnimationEffect` (`types.ts`), `effects/index.ts`, the `.glad` parser's
`EFFECTS`, the validator's `ANIMATION_EFFECTS` (with `shader-bg` and `turntable-3d` in its
loop effects, `shader-bg` on shapes with a known preset) and `data/motion-effects.json`.

**Not built:** saving onto an opened `.pptx` (the save worker has no WebGL: the shape keeps
its own fill there), the video frame renderer (it will call the same still function), the
Animate panel's labels (translations), a palette picker that maps the document's colours
to a preset's roles (templates write `colors`), the N-frame turntable, GLB models,
`axis-wave` (a loop of one axis across the letters; `axis-morph` as a loop is the whole
text's breath), and checking `axis-morph`'s `from` against the family's hosted axes.

Acceptance (`animation/batch4.test.ts`, pptx-artboard `motion.test.ts`, templates
`motion-validate.test.ts`): `every shader preset is periodic in the phase and moves only
the noise domain by seed`, `a shader plan takes its colours from the palette and falls
back to the preset's`, `an unknown preset plays aurora`, `the shader loop reports its
phase and starts at the still`, `every preset's fragment source declares what it uses and
fits 2 KB`, `without WebGL the shader mounts nothing and the shape keeps its designed
gradient`, `the shader runtime draws on the step's clock and pauses with it`, `static
exports get the still frame as a picture fill, else the designed gradient`, `the exported
page carries the shader runtime only when a page uses it`, `turntable swings in
perspective, starts and ends each period at rest`, `the glint is hidden at rest and
brightest at the swing's ends`, `axis-morph moves the axes from from to the text's own
while fading in`, `axis-morph as a loop breathes and rests at the text's own`, `axis-lens
swells the letters near the lens by a Gaussian of their distance`, `the drifting lens is a
pure function of time and seed`, `reduced: the batch-4 loops and the lens do not play;
axis-morph fades`, `batch 4 effects export to PowerPoint as listed`, `shader-bg is a loop
on shapes with a known preset; axis effects are on text` (validator), `the runtime fits
the 14 KB budget; the shader and the lens have their own`.

### 9.15 The motion showcase (2026-10-22)

Owner request (TODO.md, the motion section): the fastest way to check every effect by
eye. The showcase is a set of documents that show every registered effect, camera move
and transition, labelled, made from the registry, so a new effect is in them as soon as
it is registered.

**Where.** `packages/artboard/src/animation/showcase/` (`motionShowcase(names)`, exported as
`@gladoffice/artboard/motion-showcase`): `index.ts` builds the documents, `samples.ts` the
sample element each effect plays on, `names.ts` the labels.

**The documents** (`SHOWCASE_KEYS`):

| Key              | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slides`         | A deck: a title slide with the counts, a contents slide, then one slide per effect group (at most twelve cells in a 4 × 3 grid; a larger group continues on more slides), a slide with a cell for each of `shader-bg`'s ten presets, one slide per camera move (a far picture, a near one and text, by depth) and one slide per transition (titled with its id, `random` and `morph` included; a shared orb named `!!orb` moves between them for Morph). Every element effect except the website's. |
| `website`        | A site: a hero whose pictures parallax and whose title fades as it leaves (`scroll-fade`), a scroll reveal section, count up on scroll, a card per hover effect (`tap-press`, `hover-tilt` and `axis-lens` included), a section per scroll effect built for it (below), loops with the pause toggle and a `marquee` band across the page. Presented with web Present.                                                                                                                               |
| `app`            | A 390 × 844 app: a start screen and one screen per app transition (`shared-axis` on each of its axes x, y and z, `container-transform`, `fade-through`, `film-burn`), each titled with it; Next and Back are pressable buttons (`tap-press`) linking the screens, so each screen arrives with its transition and Back plays the back form. Presented as the clickable prototype.                                                                                                                    |
| `video`          | 1920 × 1080 pages that advance by themselves (`advanceAfter`: the sequence plus 2.5 s): entrances, data, loops and a finale, each page with a camera move and a transition, as a video template uses them.                                                                                                                                                                                                                                                                                          |
| `vertical-video` | The same at 1080 × 1920 (mobile video and social story).                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `design`         | A social post and a poster (over a `sunset-bands` shader) that animate when presented or exported: a picture's loop, titles, a sticker, a burst.                                                                                                                                                                                                                                                                                                                                                    |

**Website scroll sections.** Each scroll effect gets a section built for what it does:
`scroll-scrub` three pictures, each scrubbing another entrance (`of` rise, zoom, wipe) over
its own window; `pin-scrub` a section that is a group, pinned for two screens while three
stacked pictures cross-fade in thirds of the pin (`scroll-scrub` of `fade` in their slices);
`sticky-stack` four cards (groups) down a tall band; `h-scroll` a track of six pictures
wider than the page; `fixed-backdrop` a picture that stays (`span` section) while
paragraphs scroll past; `scroll-theme` two sections without fills of their own, each with
its colour; `scroll-fade` a title and a picture; `scroll-value` a year from 1900 and a
clock from 05:07. A scroll effect without a section of its own gets two pictures at depths
and a label.

**Cells.** Each cell is a card with its number, its effect's id, its English name and a
sample suited to the effect: text for text effects (a variable font, Instrument Sans, for
`axis-morph` and `axis-lens`), a number for count-up and odometer, a split-flap board, a
picture for picture and material reveals, `infinite-zoom`, `carve`, `drip`, `film-burn`,
`row-build` and `turntable-3d`, the "after" picture over a grey "before" one in the same
box for `slider-reveal`, a chart for `chart-grow` (a bar chart with three earlier periods
for `bar-race`), a bar for progress effects, a gauge for `needle-sweep` (a dial, the needle
drawn at its value turning about its foot, a hub over it), groups for the group effects (six
shapes for `parts-reveal`; five cards for `deal`; three parts with callout lines and labels
for `explode` and `callout-draw`; stroked shapes, a rule and a word for `inscribe`; a
honeycomb of cells for `radial-stagger`; three courses of bricks for `build-up`), a
gradient for `mesh-drift`, a rectangle for `shader-bg` (one per preset on its own slide), a
button (a group: pill and label) for `tap-press`, a drawn shape or line for strokes, a
silent clip for the media effects, a curve for `path`, else a shape that reads as the
effect (a heart beats, a flame flickers). An effect without a sample of its own takes the
catalogue's preview sample, else a shape. Entrances, emphasis, exits, paths and media play
automatically one after another, left to right and top to bottom, each starting 350 ms
after the one before ends (the first 600 ms after the slide appears): a click per row would
be clearer only for a few cells, and a page of twelve plays in about twenty seconds. Loops
start after the sequence and never stop (a loop's `stop` is set to 0).

**Names.** From the Animate panel's catalogue (`animation/catalogue.ts`): each id's English
label under it, the catalogue's groups and their order (`namesFrom` reads any module of
that shape, so tests can pass their own).

**Opening them** (decided 2026-10-22). The address `#/showcase/motion` opens all six
documents as new tabs, the deck in front; `#/showcase/motion/<key>` opens one. It works in
every build, the static preview included, because the documents are made in the browser
when the address is opened (a lazy chunk; the initial JavaScript is unchanged). Nothing in
the app links to it and no showcase file ships: it is not in the template gallery, the
template site or any menu, so end users do not meet it, and that is fine. A document is
opened under an id that includes a hash of its text, so after a build with new effects
the address opens the new version in a new tab rather than showing an old one. The user
presses Present (F5) in each.

**Regenerating.** Nothing to re-run: a build with new effects shows them. `node
packages/templates/tools/motion-showcase.mjs [--out <dir>]` writes the same documents as
`.glad` files (for File > Open or the CLI) and prints what they cover; `--check` writes
nothing and fails when a registered id is missing. When an effect needs a better sample
than its kind gives, add it to `BY_ID` (`samples.ts`); a scroll effect that needs a page
structure gets a case in the website's scroll sections (`index.ts`).

Acceptance (`animation/showcase.test.ts`, `apps/web/tests/routes.test.ts`, E2E
`motion-showcase.spec.ts`): `every registered effect, camera move and transition is in the
showcase`, `the showcase documents survive saving and reopening`, `every showcase page
builds its timeline and samples without errors`, `cells play one after another`, `loops
keep going in the showcase`, `the names come from the catalogue given, else the ids`,
`every registered id has its English name from the catalogue`, `the multi-card scroll
effects, the compare, the needle and the group effects get samples of their own`, `the app
arrives with each app transition and its buttons press`, `the same registry gives the same
files`, `the motion showcase has its own address`, `the <key> showcase presents to the end
without errors` (E2E, one per document), `the address opens every showcase document, the
first in front` (E2E).

### 9.16 Hand-made flagships, batch 1: photography, painting and drawing (2026-10-22)

Owner request: motion that is clearly designed, measured against the hand-made
`presentation-tidal-marsh-restoration-report-g2262`. One flagship presentation per family is
choreographed by hand, page by page: the family's material effect leads, each page has one
idea and one hero moment, the rest is quiet support; click steps where a presenter talks
through points; neighbouring pages differ in transition and rhythm.

A hand-made template has element animations and no `motion.version` (7.10, existing motion):
its `motion` keeps only `family`, so auto-animate skips it (`skip: 'hand-made'`) and never
replans it. Layout, text and pictures are untouched.

| Family             | Flagship                                               |
| ------------------ | ------------------------------------------------------ |
| photo-editorial    | `presentation-helios-built-horizon-g13288`             |
| photo-aerial       | `presentation-ledger-green-lane-g5005`                 |
| photo-studio       | `presentation-glaze-and-thread-g8711`                  |
| photo-cinematic    | `presentation-northbound-move-map-g13176`              |
| photo-film         | `presentation-maof-rooftop-zine-g13086`                |
| photo-process      | `presentation-singapore-order-handover-case-g4580`     |
| watercolour        | `presentation-jamaica-clubhouse-garden-review-g4568`   |
| gouache            | `presentation-bandung-library-fifty-years-tl001`       |
| oil-paint          | `presentation-atelier-linen-sample-register-g5380`     |
| pastel-crayon      | `presentation-little-stage-lab-g10409`                 |
| ink-wash           | `presentation-kenya-cloudline-learning-identity-g4552` |
| impressionist      | `presentation-shanghai-cloud-route-g6346`              |
| classical-painting | `presentation-ireland-weather-screenings-g8615`        |
| quiet-minimal      | `presentation-jamaica-sound-specimens-g8064`           |
| pencil             | `presentation-prairie-porch-g12231`                    |
| pen-line           | `presentation-puddle-instruments-g12412`               |
| chalk              | `presentation-scotland-trail-reading-g10032`           |
| doodle-cartoon     | `presentation-tiny-bean-first-year-tl031`              |
| technical          | `presentation-ireland-room-for-weather-g12313`         |

Two websites follow the same idea with scroll reveal, scroll pieces and hover:
`website-listening-courtyard-g6503` (photo-studio: each page's hero lit differently, fading
as it scrolls away) and `website-slant-room-g12017` (ink-wash: paintings spread from wet
points and drift against the scroll, headings written with a nib). photo-screen has no
template and expressive has no presentation, so they have no flagship.
Lessons for the engine and for auto-animate, found while making them: the turntable's
glint and `sheen` light the whole box of a cut-out, outside its alpha (use the turntable
with `glint: false`, no sheen on cut-outs); `draw-on` does not hide a dashed stroke before
it starts (dashed seams take `wipe`); `progress-fill` on a bar about as tall as it is wide
picks the wrong axis (vertical bars take `wipe` from the bottom); impressionist's `dab-in`
is not built (dry `brush-reveal` with eight strokes stands in).

Acceptance (`auto-animate-v2.test.ts`): `the hand-made flagships of the photo, painting and
drawing families are skipped`.

### 9.17 Signatures as built: the remaining material and assembly effects (2026-10-22)

The material and assembly signatures of 9.3 that the families of section 3 name and that
were not built yet, so that the flagship designers no longer have to stand in for them
(9.16: `row-build` for `stitch` and `weave`, `blinds` for warp, weft and folds, `iris` for
`pattern-grow`, `spotlight` for `backlight`, `tier-drop` for `stomp`, dry `brush-reveal`
for `dab-in`). On the engine of 9.6 with the parts, pieces, members and masks of 9.7 to
9.13. Every effect is seeded by the element's id (`ctx.seed`), fades in 200 ms under
reduced motion, ends at the element as designed (static exports draw that), plays in
present mode, the Animate panel's preview and the HTML export, and is written to
PowerPoint as its nearest preset with the loss in the export notice. Where a row of
section 2 and this section differ, this section is what is built.

**The runtime budget.** None of them adds code to the base runtime except one frame field
(`hard`, below). Most compile to keyframes the player already plays (clip polygons,
filters, 3-D turns, ghost pieces, overlays, members). Four patterns need a mask: they live
in an optional module, `material-sig.ts` (`signatureMask`, the same contract as
`materialMask`: a pure arrival map from pattern, seed, size and parameters), which an HTML
export carries only when one of its pages plays one of them, combined with the material
engine when both are used (`maskSource`). The live players and the video frame renderer
use both through `anyMask`. `pixel-resolve` steps through SVG filters the renderer draws
(MotionParts), as `carve` does, through the same frame field.

**Measured** (2026-10-22, gzip, unminified): the base runtime with every piece and the
scroll module is 14,198 bytes (14,180 before; the `hard` shadow in the player), under the
14,336 budget; the signature mask module is 1,606 bytes on its own (a test keeps it under
2 KB) and travels only with pages that play one of its patterns.

**New frame field.** `hard`: a hard offset shadow, px down and right, black (a CSS
`drop-shadow(h h 0 #000)` composed into the element's one filter, after the lift and the
plates; the video renderer draws it as a filter). At rest 0.

**Ghost pieces in video.** A ghost piece (9.8) now carries its frame's clip (`inset`,
`circle`, `polygon`) and filters in the video renderer too, as the player draws them: a
folded half is a copy of the element clipped to that half.

| Effect             | Kind             | Params (defaults)                                                              | Built as                                                                                                                                                                                                                                                                                                                                                                                                                                         | Reduced | PowerPoint (notice)    |
| ------------------ | ---------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- | ---------------------- |
| `stitch`           | entrance         | `kind` cross / running / satin, `cell` 2.5 (% of the width), `from` left, 1800 | a stepped clip polygon (15 frames a second): the element is a grid of cells stitched in serpentine rows from `from` (top or bottom: rows from that edge; left or right: the first row starts on that side); a band of cells runs ahead of the finished ones: `cross` each a `/` half (the upper-left triangle), `running` every other cell (the out pass), `satin` under a slanted front; the finished cells catch up (the `X`, the return pass) | fade    | wipe from the top      |
| `weave`            | entrance         | `warp` 24, `weft` 24, `from` left, 1600                                        | a stepped clip polygon: every other warp column hangs down from the top edge over the first 35 %, then the weft rows pass one after another, each crossing the warp cell by cell from alternate sides (the first from `from`), filling the gaps; `from` bottom weaves from the bottom edge                                                                                                                                                       | fade    | wipe from the top      |
| `pull-print`       | entrance         | `paper` #f3eee3, 1400                                                          | a sheet (an overlay in `paper`) is laid on over the first 20 %; the element shows mirrored through it (the block inked), the sheet goes opaque and the element turns the right way under it; then the sheet peels off towards the viewer from its top edge (`rotateX` to −85°) and is gone                                                                                                                                                       | fade    | wipe from the bottom   |
| `cut-unfold`       | entrance         | `axis` vertical / horizontal, 1000                                             | the element shows only its first half (left, or top) while a ghost copy clipped to the other half lies folded over it (turned 180° about the axis, a little shaded); after 30 % the copy swings open about the axis in perspective (`settle`) and the element is whole at the end                                                                                                                                                                | fade    | Split                  |
| `fold-unfold`      | entrance         | `panels` 3 (2–4), `axis` y / x, 1200                                           | as `cut-unfold` with `panels` panels: the first shows, then each next panel (a ghost copy clipped to it) unfolds from lying over the one before about their shared crease, in turn, overlapping by a third, shaded while it turns                                                                                                                                                                                                                | fade    | fade                   |
| `tile-flip`        | entrance         | `tiles` 8 (a side), `order` diagonal / spiral / rows / random, 1400            | mask (`signatureMask`): the box as `tiles` × `tiles` tiles, each opening from its vertical centre line outwards (a tile turning edge-on to face-on) over 35 % of the run, the tiles in `order`                                                                                                                                                                                                                                                   | fade    | fade                   |
| `lead-light`       | entrance         | `panes` 12, 1600                                                               | the element fades in dark: every pane (a seeded Voronoi cell of the box) is an overlay whose backdrop filter darkens and greys the glass under it, so the leading reads first; then the panes light one after another in seeded order (each overlay fades in 8 % of the run) while the element brightens past its own and settles (backlit glass)                                                                                                | fade    | fade                   |
| `paint-fill`       | entrance         | `line` 0.35, `regions` 10, 1600                                                | the element fades in as line art: region overlays (seeded Voronoi cells) whose backdrop filter thresholds the picture at `line` (grey, `brightness(0.5/line)`, `contrast(12)`); then the regions take their colour one after another, largest first, each overlay fading out                                                                                                                                                                     | fade    | fade                   |
| `pattern-grow`     | entrance (group) | `fold` 8, `stagger` 120, 1200                                                  | on a group (members): the children by ring (their distance from the group's centre, rings parted where the distances jump) and within a ring by their sector of `fold` (the motif, then its rotations), each scaling in from half its size, rings `stagger` apart, fitted to the run; on another element, a star clip of `fold` points grows from the centre ring by ring, turning half a sector into place, until it covers the box             | fade    | fade                   |
| `backlight`        | entrance (group) | `part` auto / screen / figure, `from` (side), 1500                             | a lone element is the screen: it lights up warm (brightness from 0.1 and sepia from 0.6 to past its own and back) over the first 55 %; on a group (members), its largest child is the screen (the first 800 ms of the run) and the other children are silhouettes that slide in from the nearer side and swing on their top edge, damped, after it                                                                                               | fade    | fade                   |
| `halftone-develop` | entrance         | `cell` 10 (px at 1080), `angle` 45, 1400                                       | mask: a halftone screen at `angle` whose dots grow from nothing until they merge into continuous tone exactly at the end; the mask keeps at least 4 px a cell (a cell grows on large elements) and at most 480 px on its long side                                                                                                                                                                                                               | fade    | fade                   |
| `dab-in`           | entrance         | `shape` dab / dot, `size` 2.5 (% of the width), 1400                           | mask: seeded dabs (short strokes at seeded angles; `dot`: round dots, pointillist) on a jittered grid, each arriving at its own seeded moment, so the picture builds up dab by dab                                                                                                                                                                                                                                                               | fade    | fade                   |
| `spray-in`         | entrance         | `stencil` off, `from` left, 1000                                               | mask: a spray cone passes along the element's long axis in three serpentine bands from `from`, speckled, soft at the band's edges; with `stencil` the paint builds up as speckle over the whole element at once (the edge is the element's own, hard)                                                                                                                                                                                            | fade    | wipe from `from`       |
| `pixel-resolve`    | entrance         | `from` 32 (px), `steps` 6, 900                                                 | the element pixelated in blocks of `from` px, halving each step to none (`steps` holds); SVG pixelation filters (`feFlood`, `feTile`, `feMorphology`) drawn by MotionParts with the carve's ids (`gc-<id>-<k>`), stepped through by the frame field `carve`                                                                                                                                                                                      | fade    | fade                   |
| `key-block`        | entrance         | `blocks` 3, 1800                                                               | filters and plates: the key block first (grey, high contrast, bright: the line only) over 30 %, then `blocks` colour blocks print in turn, each landing a little misregistered (the `plates` field, seeded offsets) and sliding into register while the colour, contrast and brightness step back to the element's own                                                                                                                           | fade    | fade                   |
| `iso-build`        | entrance (group) | `rise` 40 (px at 1080), `stagger` 90, 1000                                     | on a group (members): the children back to front (the highest bottom edge first, then left to right), each rising `rise` from below its place and fading in, `overshoot`, so it settles with a small bounce; a lone element rises the same way                                                                                                                                                                                                   | fade    | fly in from the bottom |
| `glitch-in`        | entrance         | `slices` 6, 450                                                                | 300 ms of glitch on 60 ms frames, then it locks: horizontal slices appear in seeded order, each first a seeded part of its width (a clip polygon), while the element jumps sideways and its colour plates split horizontally (`plates`) and the hue jumps; the visible area only grows, so it never flashes                                                                                                                                      | fade    | fade                   |
| `crt-on`           | entrance         | `scanlines` 8 (%), 700                                                         | a bright dot opens to a horizontal line (`sx`), the line to the full screen (`sy`), brightness falling from 3 to its own; faint scanlines (an overlay at `scanlines` % black) fade out over the last 30 %                                                                                                                                                                                                                                        | fade    | zoom                   |
| `smear-in`         | entrance         | `from` left, 360                                                               | flies in from `from` across 45 % of the run, stretched along its travel (1.6) and blurred, overshoots by a few px squashed (0.92) and settles                                                                                                                                                                                                                                                                                                    | fade    | fly in from `from`     |
| `stomp`            | entrance         | 450                                                                            | three held frames (`steps`): from 130 % to 112 % to its size, with a hard shadow (`hard`) of 12, 8, then 4 px; the page jolts 3 px down on the landing frame; at the end the shadow is the element's own                                                                                                                                                                                                                                         | fade    | zoom                   |
| `scroll-unroll`    | entrance         | `axis` x / y, `from` left, `rod` #6b4423, 1600                                 | an inset clip opens from `from` (`axis` x: left or right; `axis` y, a hanging scroll: the top, or the bottom with `from` bottom; `glide`) while a rod (an overlay beside the element, a shaded bar a little longer than the paper) rides the opening edge and fades at the end                                                                                                                                                                   | fade    | wipe from `from`       |

**Families** (`data/families.json`, auto-animate v3's pools): the ids were already in
their family's slots as planned ids (played as their fallbacks until now); this batch adds
`pull-print` to relief-print and screen-print, `lead-light` to tile-glass-ceramic,
`halftone-develop` and `paint-fill` to comics, `glitch-in` to digital-neon, pixel-retro and
kitsch-web, `crt-on` to pixel-retro and kitsch-web, `spray-in` to neo-brutal,
`scroll-unroll` to ink-wash, `key-block` to relief-print, `iso-build` to toy-clay and
vector-3d, `fold-unfold` to fold-cut and `dab-in` to folk-painting's pictures. Re-planning
the affected families is a run of the tool (7.9) with `--family`.

**Not built:** `stitch` by colour region (the mask has no picture; rows only) and the
satin and running kinds along outlines; `weave`'s over-and-under shading; `halftone-develop`'s
`keep` (a static page must equal the final state); `tile-flip`'s gold seams; `key-block`'s
bokashi gradient on skies; `pattern-grow` guessing the fold from the shapes (it is a
parameter); `lead-light` and `paint-fill` reading the picture's own leading and regions
(the regions are seeded cells); `spray-in` along the element's outline; PowerPoint's
Checkerboard and Dissolve In (9.4).

Acceptance (`animation/signatures.test.ts`, `export/video/fields.test.ts`, pptx-artboard
`motion.test.ts`, templates `motion-validate.test.ts`): `every signature effect ends at
rest`, `stitch stitches serpentine rows with a band of half stitches ahead`, `weave hangs
the warp, then passes the weft row by row`, `pull-print shows the block mirrored under the
sheet, then peels the sheet away`, `cut-unfold swings the folded half open about the axis`,
`fold-unfold unfolds each panel in turn about its crease`, `the signature masks reach full
coverage exactly at the end and are seeded`, `tile-flip opens tiles in their order`,
`halftone dots grow from the cell centres`, `lead-light and paint-fill light their regions
one after another`, `pattern-grow builds a group ring by ring`, `backlight lights the screen,
then swings the silhouettes in`, `pixel-resolve halves its blocks each step`, `key-block
prints the key, then registers each block`, `iso-build raises a group back to front`,
`glitch-in locks after 300 ms and never shows less than before`, `crt-on opens a line to the
screen`, `smear-in stretches along its travel and overshoots`, `stomp steps down with a
shrinking hard shadow and jolts the page`, `scroll-unroll opens behind a travelling rod`,
`the signature effects fade under reduced motion and are listed in the PowerPoint notice`,
`the signature mask module is exported only when a page uses it`, `the runtime fits the
14 KB budget`, `a ghost is clipped and filtered in video`.

### 9.18 Hand-made flagship websites, batch 2 (2026-10-22)

One flagship website per family that had a website template and no hand-made flagship,
choreographed with the scroll vocabulary of 9.11 (best-designed English or multi-page
template first). Each page: the hero arrives on load and fades on scroll, its pictures take
parallax, links and buttons take hovers, the current page's nav and footer link go to the
page's top section and calls to action link to sections (in-page or on another page), and
one signature scroll moment. Marked hand-made as in 9.16 (`motion` keeps only `family`).
Layout, text and pictures are untouched; where a scroll piece needed a band, existing
top-level elements were wrapped in `role: section` groups (listed per template in the
batch's review page).

| Family             | Flagship                                     | Signature scroll moments                                                            |
| ------------------ | -------------------------------------------- | ----------------------------------------------------------------------------------- |
| dye-cloth          | `website-kuala-lumpur-bingkai-senja-g10608`  | a picture dyed from grey (`colour-in`); the page takes an orange dye; a pinned list |
| tile-glass-ceramic | `website-dakar-clay-common-g6157`            | items turned over like tiles in a pin; glaze (`drip`) scrubbed on a picture         |
| toy-clay           | `website-playful-modular-homes-g6142`        | a picture dropped by scroll; a card built up; a meeting time read as a clock        |
| folk-painting      | `website-local1000-saas-landing-hero-g20270` | pinned figures counting; pinned timeline points; a comparison table filled by row   |
| architecture       | `website-hoian-courtyard-notes-g8606`        | the colour bands as a sticky stack; a courtyard plan drawn while pinned             |
| swiss              | `website-small-shop-ledger-g8087`            | ruled rows unmasked while the sheet is pinned, fees counting; a lens on the figure  |
| constructivist     | `website-kiln-ledger-g10077`                 | a block pasted on a diagonal and the page flooding orange; column rules drawn       |
| art-nouveau        | `website-jamaica-clay-nature-lab-g8297`      | a picture opening by `iris`; rows by scroll; the page darkening into the night blue |
| pop-maximal        | `website-conti-col-fiato-g12455`             | the hero pinned while its giant 3 spins; an orange beat for one verb                |
| signage            | `website-night-atelier-cairo-g8374`          | a shop board pinned and its lines put up; a picture's shutter (`blinds`)            |
| vector-flat        | `website-one-hour-out-g12592`                | a picture opened by `iris`; jobs dealt; a pinned timetable                          |
| vector-3d          | `website-foldroom-home-studio-g12569`        | a pinned gallery of flipping cards; a shelf standing up; a mint page turning white  |
| comics             | `website-scotland-half-time-kitchen-g12547`  | a bowl dropped by scroll; menu rows banking in (`skew-settle`)                      |
| atmosphere         | `website-ireland-bread-workshop-g6358`       | the stages pinned; a picture clearing like steam; the page warming at the close     |
| professional       | `website-restaurant-landing`                 | dishes served one by one while pinned; a timeline drawn; private-room figures       |

`shader-bg` is on two heroes (vector-3d `mesh-gradient`, atmosphere `film-grain`).
kitsch-web, meme and the other families without a website template have no website
flagship; geometric-ornament keeps `website-marrakech-pattern-prompts-g4276`.

Lessons for the engine, found while making them: a `scroll-scrub` of `draw-on` never hides
its line (the scrub compiles without the stroke's route; lines take `wipe`); a `scroll-value`
over a band near the page's end never reaches the written value (its passage cannot finish;
`over: 'page'` or a pin does); an entrance scrubbed in a pin is hidden while its section
scrolls in, so a pinned section keeps its heading as a normal reveal; `grid-slide` scrubbed
on a wide group only shifts it by one unit (it does not hide it before its slice); and the
HTML export writes a linked element inside a linked group as nested anchors, which the
browser un-nests, so the inner element lands outside its group (about 120 templates have
that structure; the signage flagship drops the inner link).

Acceptance (`flagship-motion-crafts.test.ts`): `<family>: <id> is hand-made, so
auto-animate skips it` for each row.

### 9.19 Flagships take the built signatures (2026-10-22)

The hand-made flagships (9.16 and 7.11) were choreographed before the signatures of 9.17
existed, so their designers stood in for them. Where the real signature reads clearly
better, it now plays instead; each designer's order, delays and intent are kept, and only
the effect, its parameters and, where the signature needs it, its duration change. Every
swap was looked at before and after (`tools/motion-frames.mjs`). The templates stay
hand-made (no `motion.version`); a `motion.palette` gains the new ids.

| Template                                                        | Element (page)                                        | Was                   | Now                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------- | --------------------- | -------------------------------------------------------------------- |
| `presentation-porchlight-commons-g8698`                         | `art-0` (1), `art-1` (4)                              | `row-build`           | `stitch` cross, then running; `cell` 8, rows from the top            |
| `presentation-singapore-prompt-weave-g4125`                     | `art-2` (1), `art-0` (3, 6)                           | `row-build`, `blinds` | `weave`; page 6 weaves from the bottom                               |
| `presentation-kogut-market-workshop-g13015`                     | `e40` (2), `e71` (6)                                  | vertical `blinds`     | `fold-unfold` (4 panels), `cut-unfold`                               |
| `website-marrakech-pattern-prompts-g4276`                       | `art-0` (pages 1–3)                                   | `iris`                | `pattern-grow`, `fold` 8, 12 and 6 after each picture's own symmetry |
| `presentation-community-screen-class-project-g6436`             | `signature`, `quote-art`, `detail-art`, `closing-art` | `spotlight`           | `backlight` (the screen); the portraits of page 5 keep `spotlight`   |
| `presentation-shanghai-cloud-route-g6346`                       | `cloud-panorama` (1), `cloud-sky` (6)                 | dry `brush-reveal`    | `dab-in`, `size` 5 and 6                                             |
| `presentation-local1000-optometry-practice-patient-deck-g20045` | `spectacles` (1), `trial-frame` (3)                   | `row-build`           | `halftone-develop`, linear, so the dots grow across the run          |
| `story-local1000-cybersecurity-tips-phishing-g20681`            | `screen-frame`                                        | `row-build`           | `crt-on`                                                             |
| `presentation-iznik-lale-woven-trade-g9176`                     | `e182` (1)                                            | `drip`                | `tile-flip`, 6 tiles in random order                                 |
| `presentation-dot-retro-futurism-space-tourism-g9394`           | `art-hero0` (1), `p4-ph1`…`p4-ph4` (4)                | `iris`                | `crt-on` (900 ms), `glitch-in`                                       |
| `presentation-wien-film-table-g8436`                            | `context-art`, `section-material`, `inventory-art`    | `iris`                | `dab-in` `shape` dot, 1400 ms                                        |
| `presentation-naghsh-ceramic-wayfinding-g9321`                  | `e323` (5)                                            | `iris`                | `paint-fill`, `line` 0.2 (lines only, no dark fields), 1600 ms       |
| `presentation-durban-tiny-game-g12618`                          | `agenda-tool-oval` (4)                                | `iris`                | `halftone-develop`, 1000 ms                                          |
| `presentation-bakery-quarter-g6231`                             | `e2` (3)                                              | `iris`                | `pull-print`: the deck now carves, inks and pulls                    |
| `presentation-inkblot-specimen-g13297`                          | `image-287` (6)                                       | `plate-register`      | `pull-print`; the other pages keep the family's plates               |

**Kept** (the stand-in reads better): `presentation-local1000-optometry-practice-patient-deck-g20045`'s
`acuity-paper` keeps `row-build` (a near-white sheet: a halftone would not show, and rows
suit an eye chart); the phishing story's `email-card` keeps `row-build` (`pixel-resolve`
of a flat card shows only its corners); `presentation-civic-compass-walk-g12279`'s
buildings keep `build-up` (on a flat site plan a block growing from its base reads as a
building; `iso-build` slides it up and bounces); `presentation-alberta-living-ornament-g7026`
keeps `iris` (art nouveau's own signature; `lead-light` reads as dark wedges on a façade
photo); the space-tourism porthole keeps `iris` (it is round).

**Found in the signatures** (left for the engine): `dab-in`'s mask is at most 240 px on its
long side, so on a full-width picture each mask pixel is about 8 px and the dabs have
stepped edges (larger `size` hides it); `tile-flip` in `diagonal` order on a tall picture
joins each column's slits into tapering streaks that read as `drip`, not tiles (`random`
or `rows` read as tiles); `paint-fill` and `lead-light` show hairline seams between their
region overlays; `pull-print`'s sheet is the element's box, not its crop, so on an oval
picture a square sheet is laid and peeled; folk-painting's family signature names
`dab-in` `shape: petal`, which the mask does not have (it plays as `dab`).

Acceptance (`flagship-motion-crafts.test.ts`): `the flagships play the built signatures
where their designers stood in`.

### 9.20 Gaps the flagship designers found (2026-10-22)

Found while hand-animating the flagships (9.16): ids of the catalogue the validator
rejected, a sheen that crossed empty space, a press that left the button behind, one
arrival per app screen and transition options the Animate panel could not set. Where a row
of section 2 or an earlier part of section 9 differs, this section is what is built.

**Effects the catalogue named but nobody registered.** `blur-in` (2.2, batch 1) and
`wiggle` (2.8, batch 2) were in the catalogue and in auto-animate's tables (which played
their fallbacks) but not in the build order, so they were never built. 9.8 says the H rows
of section 2 are built; three were not: the emphases `shake` and `glow-up` (2.8) and the
camera's `descend` (2.12). The first four are built now, each registered in
`AnimationEffect`, the registry, the `.glad` parser, the validator,
`data/motion-effects.json` and the Animate panel's catalogue:

| Effect    | Kind     | Params (defaults)                            | Built as                                                                                                                                                                                                                        | Reduced | PowerPoint (notice) |
| --------- | -------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------- |
| `blur-in` | entrance | `blur` 12 (px, at most 16), `from` 1.04, 800 | from blurred and `from` times its size to sharp, `settle`; the fade is done by 40 %                                                                                                                                             | fade    | fade                |
| `wiggle`  | emphasis | `angle` 3 (°), 600                           | two quick turns, `angle` to a seeded side and as far to the other, back to rest, `ease-in-out`; as a loop it wiggles at the start of each period and rests for the rest of it (a 2 s loop: 600 ms of wiggle, 1.4 s still)       | none    | teeter              |
| `shake`   | emphasis | `amount` 8 (px at 1080), `page` off, 330     | four jolts on twos (12 frames a second): `amount` sideways, then 75 %, 50 % and 25 % of it the other way each time, with a seeded vertical third of each; then at rest. `page` jolts the page (the `shake` frame field) instead | none    | teeter              |
| `glow-up` | emphasis | `level` 1 (1–4), 500                         | brightness steps up to `1 + 0.15 × level` with a glow in the element's colour of `4 × level` px over the first 20 %, holds to 70 % and settles back (`settle`): galaxy-brain panels each take the next level                    | none    | pulse               |

`descend` stays open: it needs a page taller than its frame that the camera travels down,
which no player has. The other catalogue ids without a module are not claimed as built
anywhere and stay planned (auto-animate plays their fallbacks): `brush-write`, `scan`,
`contour-rise`, `gate-weave`, `neon-hum`, `grid-scroll` and the camera's `rack-focus`.
`scroll-reveal` is how a website plays its entrances, not an id (9.7).

**Sheen on text follows the glyphs.** On a text box the band no longer crosses the box: it
lights the letters only. MotionParts draws a copy of the text (TextBody with `sheen`, the
same layout, inert, `aria-hidden`, without links, paragraph indices, shadows, strokes,
decorations or highlights) over the text, its glyphs transparent, and each run of the copy
carries the band as a background clipped to its glyphs (`background-clip: text`), sliced
per line (`box-decoration-break: clone`), so every line is swept at once whatever its
length and nothing lights the empty box around it. The band is moved by the `mark` field
(the run's `background-size`, as the highlighter's): it sits at the right end of the run's
background, which grows from nothing until the band has left the run, so the player and
its budget are unchanged; at rest the background is empty (static exports and a renderer
without text clipping show the text as it is). The band takes `band` (5–40 %) of the
background at its right end, at `angle`, white at 75 %: it is narrow as it enters a run and
about `band` of the run's width as it leaves (a background in % cannot hold a band of fixed
width that leaves every run at once). Each run of a line has its own band. The effect gives both parts (`sheen`, the box band, and
`sheen-text`); a warped text, a shape, a picture or a group keeps the box band (a picture's
masked by its alpha, 9.14), and `hover-tilt`'s sheen is always the box band.

**A press presses the whole button.** A button is usually a shape with a label (and maybe
an icon) drawn over it as separate elements, and only the element under the pointer used
to press. Now `buildTimeline` groups them (`animation/press.ts`): an element's _button_ is
the smallest element under it in the same list (the page's or its group's, earlier in it,
so drawn below) whose box holds its box within 1 px and that can be a button: not text or a
line, not hidden, not the page's ground, texture or border (`deco`), and at most half the
page's area. The **root** of a pressed text is its button (a text on nothing presses
alone); any other pressed element is its own root. A root's press group is the root and
every element whose button it is and that is not a root itself (its label, its icon, a
second line): a press on any of them presses all of them, each about the root's centre, so
the label stays in place on its pill. The members that have no `tap-press` of their own
play the root's (else the first pressed member's, in document order) as steps of their
own. Each step carries `on`, the ids whose press plays it (the hooks bind it to all of
them; the sampler presses it when any of them is pressed), and its `origin`. A pill
pressed on a card does not press the card (the pill is its own root); a pressed title
lying straight on a card presses the card with it. Templates may still group a button's
parts (a group with `tap-press` presses as one, 9.15). A shared link target is not used
to join elements: in the app templates only 130 of 992 pressed labels share their shape's
link, and two buttons to one screen are separate buttons.

**The link carries the arrival.** A screen that is both a tab and the target of a button
(a Send or a Cart screen) had one transition for both. A page link may now carry its own:
`ElementLink` `{ page, element?, transition?: { effect, duration?, params? } }` (a
`TransitionEffect`, its duration in ms, else the effect's own default; the same params as
a page's). `arrivalQuery` reads the link of the element the link is on (`via`): with a
transition, going to that screen plays it, going back to an earlier screen its back form
when it has one (`shared-axis`, `container-transform`) and else the form itself (the link
was written to play it); a `container-transform` grows from the tapped element as before.
Without one, the screen's own transition and its back form stay the fallback (9.12). So a
tab bar's links carry `fade-through` while the Send button's carries `shared-axis` or
`container-transform`, and the Send screen's own transition is what any other link plays.
The `.glad` parser drops a malformed link transition and keeps the link; the validator
reports it (an id that is not a transition, a duration outside 100–3000 ms, malformed
params, or a transition on a web link). Run links (in a text's runs) have no transition.
Decks, websites (9.5, 5) and PowerPoint ignore it. Not built: setting it in the link
popover (it needs new UI text); templates write it.

**Transition options in the Animate panel.** The params built in the 2026-10-22 review and
in 9.12 have controls under the page transition's duration (MotionParams, as the camera's):
`fade` _Through_ (none / black), `wipe`, `push`, `cover` and `uncover` _Direction_ (from
left, right, top or bottom; `wipe` defaults to left, the others to right), `shared-axis`
_Axis_ (horizontal, vertical, depth). Their defaults are the transitions' registry params,
so a default is written as nothing. Changing the duration keeps the params; picking
another transition drops them; Apply to all pages copies them. `fade`'s `white`, `circle`'s
`fill` and `rotate`, `wipe`'s `angle` and `push`'s `fade` (2.11) are still not built.

**Runtime.** The hooks bind a press to its step's `on`; nothing else in the exported
runtime changed. Measured (2026-10-22, gzip, unminified): the base runtime with every piece
and the scroll module is 14,177 bytes (14,144 before), under the 14,336 budget.

Acceptance (`animation/gaps3.test.ts`, `animation/hooks.test.ts`, templates
`motion-validate.test.ts`, `export/gladoffice-file.test.ts`): `blur-in comes into focus
from slightly larger`, `wiggle turns twice to a seeded side and rests; as a loop it rests
after 600 ms`, `shake jolts four times on twos and rests; page shakes the page`, `glow-up
steps up by its level and settles`, `every catalogue id claimed as built is registered`,
`the new effects are listed in the PowerPoint notice and fade or stop under reduced
motion`, `sheen on text sweeps the glyphs line by line and is empty at rest`, `pressing a
label presses the button under it about the button's centre`, `a pressed button presses
the labels on it`, `a pill on a card presses without the card`, `the hooks press every
element of a press group`, `a link's transition plays going there and its back form going
back`, `without a link transition the screen's own plays`, `link transitions survive the
parser; malformed ones are dropped`, `a link transition is validated`, `the panel offers
the transition options and changing the duration keeps them`, `the runtime fits the 14 KB
budget`.

### 9.21 Website flagship fixes (2026-10-22)

Found while hand-animating the website flagships. Where 9.11 or an earlier section differs,
this section is what is built.

**A link inside a linked element.** About 120 templates (mostly websites and apps) put a
linked element in a linked group (a card that opens its page with a button of its own).
The HTML export wrote nested anchors, which the browser pulls apart, so the inner element
landed outside its group. Now the innermost link wins: `renderPageMarkup` turns links into
anchors from the inside out, and an element that holds a link is not an `<a>` but keeps
its place with `role="link"`, `tabindex="0"`, `data-href` (and `data-blank` for a web
address) and a pointer cursor. A small runtime (`export/html/links.ts`, `artboardLinks`,
only in pages whose markup has one) follows it on a click outside the inner links and on
Enter, by clicking a real anchor it adds for the moment, so the deck's slide links, a
site's in-page links and Present's frame (which only follows anchors) see an ordinary
link; it listens in the capture phase and stops the original event, so a deck does not
also turn the slide. The editor's own Present follows the innermost link already.

**A scrubbed draw-on hides its line.** `scroll-scrub` compiled its `of` without the
element's stroke (`route`, `drawn`; `parts.ts` `strokeOf`, which entrances use), so a
shape's outline had no page-px length, and the scroll module made animations only for
steps with keyframes of their own, so a draw-on (which moves only its stroke and fill
parts) was never animated and its line always showed. Both are fixed: a scrubbed draw-on
draws exactly as the entrance does, by the scroll.

**Windows end at the end of the page.** A window that would end below the last scroll
position (the page's height as designed, plus its pins, less the viewport) ends there
(`scrollMath(pins, vh, H)`; the sampler's `view.page`, else the page's height): a
`scroll-value` over a section near the page's bottom reads as written at the end of the
page, and a scrubbed entrance there finishes. A window that would start after that point
starts and ends there.

**A pinned section never arrives empty.** Steps in a pinned section follow the pin's
progress, so before the pin starts (while the section scrolls in) every scrubbed entrance
in it showed its first frame, and a section of entrances arrived empty. Now a step whose
slice starts at the pin's start (`from` 0) plays from the section's arrival: its window
starts one viewport before the pin (the section's top at the viewport's bottom) and still
ends at its slice's end (`w[1]` −1 in pin progress, scaled by the pin's length). Steps of
later slices wait, showing their first frame, for their turn, which is what a slice means.

**`grid-slide` scrubbed** moves as the entrance does: `units` grid units (a column, 1/12 of
the page by default) along its axis, whatever the element's width. This is by design (the
effect is the grid's step, 2.2); to carry a wide group across the page, scrub `path` or
`block-slam`, or raise `units`.

**Runtime.** The base runtime with every piece and the scroll module is 14,265 bytes gzip
(14,177 before: the end of the page and the arrival in `scrollMath`, parts-only steps in
the scroll module), under the 14,336 budget; the link runtime is outside it, in a page only
when it needs it.

**A link that repeats its group's link** (owner decision, 2026-10-29). Most links inside
linked elements (1,347 of 1,451 in 398 templates) go where the element around them goes: a
button group and its label linked to the same page. The export drops such an inner link (the
same page and element, or the same web address), so the element around it is an ordinary
`<a>`: middle and Ctrl/⌘ clicks open it in a new tab and its address can be copied. Only an
inner link to another place keeps the `role="link"` fallback above; links a user nests on
purpose are theirs.

Acceptance (`export/html/html.test.ts`, `export/html/links.test.ts`,
`animation/scroll.test.ts`, `animation/scroll-dom.test.ts`): `a link inside a linked group
is the only anchor; the group links by keyboard and click`, `an inner link to where its group goes is dropped and the group is the anchor`, `a group around a link follows
its own link on a click outside it and on Enter`, `only pages with a link around links
carry it`, `a scrubbed draw-on hides its line and draws it by its length on the page`, `the
scroll module draws the stroke of a step that moves only its parts`, `a scroll value near
the page bottom reads as written at the end of the page`, `the first slice of a pinned
section plays while the section comes in`.

### 9.22 Signature effect fixes (2026-10-22)

Found on the flagships after 9.17. Where 9.17 differs, this section is what is built.

- **`dab-in`'s mask scales with the element:** its long side is a third of the element's,
  from 240 to 640 px (it was capped at 240, so a full-width picture showed its dabs' edges
  in 8 px steps); a 21-frame sprite then stays under 16,384 px wide.
- **`tile-flip`'s tiles are square:** `tiles` counts them across the shorter side and the
  longer side gets as many as keep them square (at most 24), so the default `diagonal`
  order reads as tiles on a tall or wide picture instead of tapering streaks; `spiral` is
  centred on the box, `rows` runs across the longer rows.
- **`paint-fill` and `lead-light` regions overlap by 1 px:** each region's clip grows by a
  pixel away from its centre (`calc()` in the polygon), so no hairline of the element shows
  between neighbouring regions while they are filtered.
- **`pull-print`'s sheet takes the element's outline:** the overlay is clipped as the
  element is drawn: a shape by its outline, a picture by its mask or corner radius
  (`EffectContext.clip`, a CSS `clip-path`; `parts.ts` `outlineClip`).
- **`dab-in` `shape: petal`** (folk-painting's pictures) is built: teardrop strokes at
  seeded angles all round, as one-stroke folk painting lays petals; the Animate panel offers
  it as _Petals_.

Acceptance (`animation/signatures.test.ts`): `dab-in's mask scales with the element`,
`tile-flip's tiles are square on a tall picture`, `regions overlap by a pixel`, `pull-print's
sheet is clipped to the element's outline`, `dab-in paints petals`.

### 9.23 Hand-made flagship websites, batch 1 (2026-10-22)

Owner request: one flagship website per family of the photography, painting, drawing,
printmaking and paper-and-craft groups, choreographed by hand with the scroll vocabulary of
9.11 and 9.13, as a web motion designer would. Each is the family's best-designed website
(English and multi-page where the family has one), hand-made as in 9.16 (no
`motion.version`). Every page follows one plan, used with restraint:

- the hero arrives on load with the family's signature on its picture, then fades as it
  leaves (`scroll-fade`, opacity 0, 48 px up, over 0.9 viewports) while its picture drifts
  (`scroll-parallax`);
- one signature scroll moment a page: a pinned section whose parts play in their slices
  (`pin-scrub` with `scroll-scrub` steps), a sticky stack of opaque cards, a value counted by
  the scroll inside a pin, or a picture scrubbed through a key-frame reveal (`colour-in`,
  `focus-in`, `iris`, `wipe`, `row-build`, `plate-register`, `card-flip`, `fold-up`, `carve`);
- the page colour shifts (`scroll-theme`) only where the page shows between bands, and only
  to a palette colour;
- parallax on large pictures; `hover-underline` on nav and footer links, `hover-fill` on
  call-to-action labels, `hover-lift` on cards, `hover-zoom` on card pictures;
- links to sections (`{ page, element }`): a site's overview links to the section that
  tells the rest, on its own page or another.

Layout, text and pictures are untouched. Flat layouts had their bands wrapped in
`role: section` groups (children keep their places) where a pin, a stack or a band needs
them: a pin holds a top-level group, and a sticky stack's cards are item groups inside one
parent section. Hero buttons whose group and label both carried a link keep one of the two
(below).

| Family             | Flagship website                                    |
| ------------------ | --------------------------------------------------- |
| photo-editorial    | `website-local1000-casa-falesia-ocean-light-g20083` |
| photo-aerial       | `website-maker-departures-g6150`                    |
| photo-film         | `website-nonna-pina-gelato-tl010`                   |
| photo-process      | `website-pune-attention-room-g10229`                |
| watercolour        | `website-weather-walk-club-g8096`                   |
| gouache            | `website-local1000-ecommerce-shop-hero-g20340`      |
| oil-paint          | `website-after-hours-supper-g6518`                  |
| pastel-crayon      | `website-small-sky-club-g10628`                     |
| classical-painting | `website-nigeria-small-shop-ledger-g8469`           |
| quiet-minimal      | `website-pantry-notebook-table-g6570`               |
| pencil             | `website-india-joinery-interiors-g8154`             |
| pen-line           | `website-new-zealand-field-notes-g6351`             |
| chalk              | `website-south-africa-after-school-table-g4061`     |
| doodle-cartoon     | `website-mango-yard-family-weekend-g12680`          |
| technical          | `website-woven-family-day-g10135`                   |
| natural-history    | `website-southern-field-trip-g8265`                 |
| relief-print       | `website-dog-field-club-g8165`                      |
| intaglio           | `website-steady-shop-controls-g6343`                |
| screen-print       | `website-lantern-fold-weekend-g10059`               |
| newsprint-xerox    | `website-south-africa-hand-to-hand-g4140`           |
| ephemera           | `website-brno-ticket-walk-g8261`                    |
| paper-layers       | `website-workflow-stage-studio-g6498`               |
| fold-cut           | `website-little-makers-yard-g6330`                  |
| collage-scrapbook  | `website-aotearoa-letter-fair-g8441`                |
| stitch-textile     | `website-loose-thread-writing-g10705`               |
| weave-knit         | `website-shetland-fair-isle-knitting-trust-g14731`  |

photo-studio, ink-wash and cartographic keep their flagships (9.16,
`website-india-river-field-atlas-g6644`); photo-cinematic, impressionist and expressive have
no website template. ephemera has no English website (the Czech one was chosen).

Found while making them (since fixed: nested links, the scrubbed and dashed draw-on, empty
pinned sections and late values in 9.21, the signatures in 9.22, the rest in 9.24):

- **Nested links in the HTML export.** A linked group (a button) holding a linked text
  writes an `<a>` inside an `<a>`; the browser closes the outer link and the label falls out
  of its button (an empty button, or a label at the top of the hero). The exporter should
  unwrap the inner link; these flagships keep the link on one of the two.
- **Hero buttons near the fold wait for a scroll.** An auto entrance in view at load but
  below the reveal's 85 % line plays only after a scroll, against 6.1 ("elements in view at
  load play with the hero").
- **`scroll-scrub` hides its effect's own `from`.** The window's `from` and `to` take the
  names, so a scrubbed `wipe` keeps its default side, `colour-in` its grey, `drop` and
  `scale-in` their defaults. A scrubbed effect that starts at opacity 0 hides a picture
  before its pin starts; a negative window `from` (−0.25) shows it greyed or blurred at the
  pin's start.
- **`scroll-scrub` of `draw-on` on a line does nothing**: the scrub compiles it without the
  element's route, so it falls back to stroke parts the scroll module does not play.
  `draw-on` (entrance or scrubbed) also does not hide a dashed or dotted stroke; rules are
  wiped.
- **Pins and page-tall decoration.** A pin moves only the top-level elements that start
  below it, so a page-tall frame or rectangle stays where it is while the page below the pin
  runs past it, and a pinned band much shorter than the viewport shows the page's ground
  below it for the whole pin. Such pages (ledger frames, full-height colour columns) have no
  pins.
- **`fixed-backdrop`** does nothing on a picture as tall as the page (no travel).
- **`scroll-theme`**: the first theme of a page cannot `blend` (nothing to blend from; it
  jumps), and a theme on a section near the page's end never reaches the viewport's centre.
- **Counted values**: `scroll-value` and `count-up` find no number in "45-minute sample
  programme" or "NZD 65, 2 h" (a number before a hyphenated word or before ", 2").
- **Signatures not built**: `pull-print` (intaglio), `scan` and `halftone-develop`
  (newsprint-xerox), `cut-unfold` (fold-cut), `stitch` (stitch-textile), `weave`
  (weave-knit), `wiggle` (doodle-cartoon's loop) are in the catalogue but not registered (the
  validator rejects them); `row-build`, `blinds`, `wipe`, `torn-reveal`, `diagonal-wipe`,
  `fold-up` and `card-flip` stand in. `plate-register` has no distance setting, so its
  12–24 px offset is a thin fringe on large pictures.

Acceptance (`flagship-motion-crafts.test.ts`): `<family>: <id> is hand-made, so
auto-animate skips it` for each website.

### 9.24 Website flagship fixes, part 2 (2026-10-22)

The rest of the engine findings of 9.23. Where 6.1, 9.11 or 9.21 differs, this section is
what is built.

**The first viewport plays on load.** The page runtime's first check (on load) starts
every element whose top is inside the viewport, not only those above its 85 % line; from
the first scroll on, the line is 85 % again. Hero buttons just above the fold play with the
hero (6.1).

**A scrubbed effect's own parameters.** `scroll-scrub`'s `from` and `to` stay its window
(so files written before keep their meaning). The effect it plays (`of`) takes every other
parameter, and a parameter written `of.` and its name is the effect's even when the name
is `from` or `to`: `{ of: 'wipe', from: 0, to: 0.6, 'of.from': 'right' }` wipes from the
right, `{ of: 'colour-in', 'of.from': 'sepia' }` starts sepia. `of.` is the spelling to
write. (Nested objects would need
a new parameter type in the file, the parser and the validator; a prefix keeps parameters
flat.) The Animate panel still sets only `of`, `from` and `to`; templates write the rest.

**Before its window a scrubbed element shows its effect's first frame**, everywhere (the
exported page, the sampler, the editor's simulated scroll): a fade or a `colour-in` is not
there yet, a `wipe` is cut away, a `scale-in` is small. Inside a pin the first slice still
plays while the section comes in (9.21); a later slice waits in that first frame. To show a
picture before its pin starts, give it a slice from 0 or a window `from` below 0, or scrub
an effect that keeps it visible (`focus-in`, `ken-burns`, an emphasis).

**Pins carry everything that follows.** A pin (`pin-scrub`, `h-scroll`) lists the elements
it carries at any depth: each one that starts below its section (a group that starts below
is carried whole; one that reaches across the section's bottom is looked into), and each
one reaching from above the section's bottom to below it (a page-tall frame, a colour
column). Elements that stick by themselves (`fixed-backdrop`, `sticky-stack`) are left to
their stick. The carried elements move down with the pin as its section does (the scroll
module writes their `top`, their own place plus the pin's travel so far; the sampler adds
the same move), so they end the pin its length lower as before, while during the pin:

- what follows a band shorter than the viewport stays right below it, so no empty gap
  opens below a short pinned band (we chose this over pinning the band in the viewport's
  centre, which leaves gaps above and below it);
- a page-tall decoration stays put on the screen with the pinned section and runs on with
  the page after it; the part of it that the move uncovers is always above the viewport.

`at(y, v)` (scrollMath, the scroll module's `at`) gives a point's place as scrolled to `v`,
which the scroll reveal uses, so content carried into view during a pin reveals there. The
scroll module writes a carried element's `top` only when it changes. Because a carried
section is at its designed place until its pin starts, the page runtime measures the
in-page link targets (`id` `s-…`) before anything moves and scrolls a link (and a page
opened at an anchor, by Present's `data-anchor` or the address's `#s-…`) to `at(y)` of the
target, where it is once the pins above it have run.

**`fixed-backdrop` as tall as the page.** With `span: page`, an element with no room left
below it (its bottom at or below the page's) keeps up with the viewport to the end of the
page; the page's frame clips what passes its end. With `span: section` such an element
still does nothing.

**`scroll-theme`.** A theme's window is the half viewport before its section's top reaches
the viewport's centre (`[top, −1, top, −0.5]`); it is taken at the window's end and, with
`blend`, mixed in over the window. Windows end by the page's end like all scroll windows
(9.21), so a theme on a section near the bottom of the page is taken there at the latest.
When the first theme blends and the page's own background is a colour (`#rgb` or
`#rrggbb`), the page's colour is a theme of its own from the start, so the first one blends
from it; on a page with a gradient or a picture the first theme still changes at once.

**Numbers in words** (`countToken`, docs/spec/editors.md, Count up): a number followed by
a hyphen and a word (`45-minute`) counts, as before; a figure may now be a longer text that
opens with its number (only signs, currency and spaces before it: "45-minute sample
programme"), and `scroll-value` counts the first number of a text of any length. An ISO
4217 currency code may stand right before the number ("NZD65"; "IPX7" is still a code). A
comma and a space after a number start a list, not a range ("NZD 65, 2 h": 65 counts;
before a four-digit number it is a date, "Nov 14, 2026"). The month and am / pm checks and
the count of other digits (phone numbers) look at the whole of a short text and at the words
within 24 characters of the number in a longer one. Auto-animate still counts only texts of
24 characters or fewer.

**`plate-register` `distance`.** The plates start `distance` % of the element's shorter
side away, give or take a third (seeded); 0, the default, keeps the standard 12–24 px. The
Animate panel offers it as _Offset (0: standard)_, 0 to 10 %.

**Runtime.** The base runtime with every piece and the scroll module is 14,244 bytes gzip
(14,265 before; the page colour now uses the windows' progress, and the carried elements'
places moved from fit to scroll), under the 14,336 budget. The first-viewport reveal and
the in-page links are in the page runtime, outside it.

Acceptance (`animation/web4.test.ts`, `animation/scroll-dom.test.ts`,
`export/html/runtime.test.ts`): `everything in the first viewport plays on load, also below
the reveal line`, `a scrubbed effect's own parameters are written with of. before them`,
`of- is read as of.`,
`an in-page link to a section below a pin goes where the pin places it`, `old files read
from and to as the window`, `before its window a scrubbed element shows its
effect's first frame`, `a pin moves the elements below its section whatever their nesting`,
`a pin carries nested elements below it in their groups`, `a page-tall decoration runs on
with the pinned section`, `what follows a short pinned band comes with it, so no gap opens
below it`, `a sticking element is left to its stick`, `a fixed backdrop as tall as the page
stays on the screen to the end of the page`, `the first page colour blends from the page's
own`, `a page colour near the page's end changes by the end of the page`, `a number before
a hyphen and a unit word counts, in a text of any length`, `a currency code before the
number and a list after it do not stop a count`, `codes, ranges and long sentences that do
not open with a number still do not count`, `plate register's distance scales with the
element`, `the Animate panel offers the distance`.

### 9.25 Hand-made flagships, round 2 (C) (2026-10-22)

Owner request: a second round of hand-made flagships for the graphic-design, digital,
animation-and-mood, humour and professional families, as 9.16 did the first: per family a
second presentation unlike the first flagship in subject, language and layout, and one
design piece (post, invitation, card, announcement or YouTube thumbnail) that plays as an
animated post or exports to video. The family's signature leads on several elements a page,
each page has one hero moment and differs from its neighbours, decks step on clicks where a
presenter talks, and plain `rise` and `fade` stay under about a third of a page's entrances.
Marked hand-made as in 9.16 (`motion` keeps `family` and `palette`, no `version`); motion
only, layout, text and pictures untouched.

| Family       | Second presentation                                             | Design piece                                              |
| ------------ | --------------------------------------------------------------- | --------------------------------------------------------- |
| pop-maximal  | `presentation-wroclaw-petla-g12470` (Polish)                    | `invitation-local1000-y2k-sleepover-glam-g20953`          |
| signage      | `presentation-park-route-case-g6556` (Chinese)                  | `announcement-nairobi-matatu-art-popup`                   |
| vector-flat  | `presentation-oaxaca-reading-tide-g12548` (Spanish)             | `social-post-local1000-renard-bleu-longues-nuits-g20906`  |
| vector-3d    | `presentation-barcelona-fold-to-last-g12350` (Spanish)          | `social-post-tabloo-collaboration-parcel-g7246`           |
| generative   | `presentation-local1000-case-study-nordic-noir-g20768` (Korean) | `social-post-westbrook-year-ahead-g5307`                  |
| comics       | `presentation-tongxi-family-quarter-g12674` (Chinese)           | `social-post-seguranet-defense-play-g13366`               |
| anime-game   | `presentation-irkutsk-neighbour-lights-g12571` (Russian)        | `youtube-apex-last-corner-g5255`                          |
| professional | `presentation-osaka-studio-quarter-g8451` (Japanese)            | `youtube-local1000-marathon-training-sub3-plan-g20107`    |
| art-deco     | none exists                                                     | `card-greek-observatory-star-party-g1215`                 |
| art-nouveau  | none beyond the flagship                                        | `card-local1000-50th-anniversary-art-nouveau-gold-g20610` |
| interface-ui | none exists                                                     | `announcement-neural-models-keynote-g1723`                |
| pixel-retro  | none exists                                                     | `invitation-local1000-gala-fundraiser-80s-neon-g20725`    |
| dark-gothic  | none exists                                                     | `youtube-fog-radio-garden-night-g7093`                    |
| atmosphere   | none beyond the flagship                                        | `invitation-honeysuckle-tea-ticket-g3035`                 |
| kitsch-web   | none exists                                                     | `card-sweet-sixteen-y2k-glitter` (borrowed)               |
| meme         | none exists                                                     | `youtube-voltara-capital-scoreboard-g13104` (borrowed)    |

neo-brutal, digital-neon, picture-book and surreal-dream have no template beyond their
flagships in these categories and are skipped. No template's styles or tags choose
kitsch-web or meme, so each plays on a borrowed piece whose own family is vector-flat and
professional: `motion.family` names the humour family, deliberately cheap (WordArt, pop-up
slams, PowerPoint blinds, on-threes clip-art and blink; a caption slam, a crash zoom held
like a reaction shot, a page quake and a deep fry). A YouTube thumbnail plays its motion
when presented or exported to video; auto-animate treated the category as print-first
(`skip: 'print-first'`) until 7.13 made it an intro category.

Ideas worth reusing: a sticker's offset outline popping a beat after its picture; a level
map whose zones pop as the route reaches them; dialogue typed with a caret in a quote
(visual novel); a hanging lantern dropped onto its hook, then `pendulum` to rest; a plotter
drawing laid down by `blinds` with many vertical slats in sequence, or a `wipe` from the
bottom at constant speed; `paint-fill` on ligne-claire drawings; a split-flap clock or
departure board (`flip-board`) on times, routes and prices; a Greek key traced corner by
corner as one meander from chained side wipes; frame sides opened from their middles by
`iris`; `fold-unfold` on a garment for a deck about folding; `cut-unfold` on an open book.

Found on the way (left for the engine). Two are bugs that show on many templates: the
character strips of `flip-board`, `odometer` and `decode` are invisible while they play,
because each strip inherits its grapheme's `-webkit-text-fill-color: transparent`
(`pieces.ts` sets only the strip's `color`), so the text is blank until it locks; and a
clip-based entrance (`iris`, `wipe`, `diagonal-wipe`) on a picture is overridden by a
`ken-burns` or `infinite-zoom` loop or the page camera's frame cover on the same picture,
whose `clip-path` keyframes fill from the page's start, so the picture shows whole at once
(the Oaxaca deck plays its irises without a camera, the marathon thumbnail its wipe without
Ken Burns). The others: `scale-in` declares only `from`, so pop-maximal's
card slot (`scale-in` with `rotate` 10) never turns; the named easings `steps(n)` and
`flicker(s)` of 1.4 are not accepted ids (only `on-twos` and `on-threes`), so a stepped wipe
cannot be asked for; `halftone-develop` with its default easing shows its dots only briefly
(9.19's flagships pass `linear`; these do too); `annotate` uncovers the element it is on, so
it needs a drawn mark in the template, and 2.5's `target` is not built; `lead-light` on a
light ornament starts as dark wedges (the art-nouveau card plays `iris` instead, as 9.19
found on a façade); `text-pop` by word on a tight display face (Bungee) closes the word gap
while the words overshoot; `pendulum` as an entrance has no fade, so it appears at its full
angle (drop it first, then swing it); the turntable's `glint` and the sheen are fine on SVG
pictures with transparent corners.

Acceptance (`flagship-motion-crafts.test.ts`, block `ROUND2_C`): `<family>: <id> is

### 9.26 Hand-made flagships, round 2 (B) (2026-10-22)

Owner request: a second round of hand-made flagships for the print, paper, craft, ornament,
building and graphic families, at the standard of 9.16: for each family (a) a second deck,
different from its first flagship in subject and, where the family allows, in language and
layout, and (b) one design piece (a post, card, banner, invitation or announcement) that plays
as an animated post or an MP4 or GIF: an intro of about 2.5 to 4 s, then stillness, with at
most one loop. Choreographed page by page with the built signatures of 9.17 and the
transition options of 9.12 and 9.20: the family's signature leads on several elements of a
page, each page has one hero moment, neighbouring pages differ in transition and rhythm,
decks take click steps where a presenter talks (three at most, never on titles or pictures),
and plain `rise` and `fade` stay under about 35 % of a page's entrances. Marked hand-made as
in 9.16 (no `motion.version`; `motion` keeps `family` and a `palette` of the effects used).
Layout, text and pictures are untouched. A page reached by `morph` gives the shared picture no
entrance of its own (the morph is its entrance).

| Family             | Deck                                                              | Design piece                                                           |
| ------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| relief-print       | `presentation-produce-ticket-proposal-g8533` (ja)                 | `card-local1000-matcha-cafe-loyalty-g20156`                            |
| intaglio           | `presentation-crete-festival-specimens-g4068` (el)                | `social-post-local1000-tattoo-studio-flash-day-g20907`                 |
| screen-print       | `presentation-luanda-cooperative-play-g10040` (pt)                | `announcement-local1000-family-storytime-festival-g20094` (th)         |
| newsprint-xerox    | `presentation-dakar-neighbourhood-walk-zine-g4131` (fr)           | `social-post-seoul-savings-cutout-ridge-g3384` (ko)                    |
| ephemera           | `presentation-orchard-day-route-g6145` (it)                       | `announcement-local1000-grand-opening-risograph-two-g20577`            |
| paper-layers       | `presentation-seoul-night-listening-receipts-g4060` (ko)          | `social-post-moran-tidal-arrival-g13356` (ko)                          |
| fold-cut           | `presentation-jakarta-paper-window-lab-g4143` (id)                | `social-post-casa-mezcal-festival-cut-g7401` (es)                      |
| collage-scrapbook  | `presentation-napoli-listening-tickets-g8446` (it)                | `social-post-akiba-paper-reserve-g13345`                               |
| stitch-textile     | `presentation-bagh-learning-weave-g9014` (hi)                     | `social-post-pemberton-golden-rally-g5373`                             |
| weave-knit         | `presentation-awana-woven-record-g3048` (es)                      | `social-post-bongo-woven-rhythm-g13364` (sw)                           |
| dye-cloth          | none (its only other deck has placeholder pictures)               | `social-post-teranga-wax-departure-g5134` (fr)                         |
| tile-glass-ceramic | `presentation-kanazawa-craft-weekend-g6341` (ja)                  | `social-post-gilded-age-glaze-g13054` (zh)                             |
| toy-clay           | `presentation-berlin-room-play-g12561` (de)                       | `card-frequency-focus-workbook-g5110`                                  |
| puppet-stage       | `presentation-local1000-touch-science-museum-astra40-g20192` (zh) | `social-post-xinghe-magpie-sleeve-g5385` (zh-TW)                       |
| geometric-ornament | none (the family has no deck)                                     | `invitation-local1000-meena-aravind-tamil-wedding-astra40-g20845` (ta) |
| folk-painting      | `presentation-crete-teaching-tile-portfolio-g6541` (el)           | `banner-local1000-petrykivka-folk-art-fb-cover-g20267`                 |
| architecture       | none (the family has one deck, its flagship)                      | `social-post-taipei-grille-parcel-g11290` (zh-TW)                      |
| swiss              | `presentation-guangzhou-play-workshop-g8594` (zh)                 | `announcement-berlin-cloud-native-specimens-g11095`                    |
| constructivist     | none (its only deck is already hand-made)                         | `invitation-primary-forms-gallery-map-g11107`                          |

wood-metal-craft and illuminated are skipped: each has one deck (its flagship) and no design
piece. Ideas worth reusing: a printed card pulled from the block (`pull-print`) then its
label stamped; a floor plan drawn as a walk, each station's frame first and the corridor run
on to it after, so no line crosses an empty box; times that flip like a departure board;
three colour passes on an offset title, the key impression stamped last with a page `shake`;
a 52-cell grid rippling along its diagonals; a picture morphing into the next page's panel;
folded strips unfolding to a bar's length while its figure counts.

Found while making them (left for the engine):

- `parts-reveal` does nothing part by part on a picture whose source is an `.svg` asset: the
  player splits only inline SVG, and pictures are not inlined in the show, so the whole
  picture fades (stood in for by `blueprint-build` and a 15° `diagonal-wipe`).
- `spotlight` with its default `reveal` easing is about 80 % open by 350 ms on a wide picture,
  so the pool hardly reads; `glide` makes it read.
- `pattern-grow` on a lone raster picture opens a star from the centre, so art with an empty
  centre (kolam corners) shows nothing for the first half.
- A vertical `grid-slide` of a full-bleed field shows a sliver of page background at the edge
  it leaves while it moves.
- `ink-roll`'s first pass inks 45 % of the pixels behind the edge, so on a light picture with
  the `reveal` easing the roll reads as finished at a third of its run (`linear` helps).
- `scan` is still unbuilt (9.20), so newsprint-xerox pictures take `row-build` (the copier's
  rows) or `halftone-develop`; `stamp` has no `shake` parameter (a second effect, `shake`
  with `page`, jolts the page).

The review page is `flagship-review/r2-b.html` (before and after strips, and each template
playing as its HTML export).

Acceptance (`flagship-motion-crafts.test.ts`, block `ROUND2_B`): `<family>: <id> is
hand-made, so auto-animate skips it` for each row.

### 9.27 Motion policy (2026-10-22)

Owner request: the author chooses how the document treats motion for the people who
watch it. First asked for websites and apps; extended the same day to every kind that
can animate (decks, designs such as posts, cards, invitations and banners, videos and
stories), with one document-level field and one place in the editor. Four choices (the
fourth, hover only, owner request 2026-11-03):

| Policy       | Label in the editor                | Level (1.5)     | What the viewer gets                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------ | ---------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `never`      | No animation                       | off             | every page in its final state: no entrances, transitions, camera, loops or marquees, no reveal or scroll effects (scrub, pins, sticking, sideways scroll, parallax, page colour, values), no shader background (the designed gradient shows), no lens, hover motion or cursor trail (links and buttons keep a still hover and focus state, 1.5); in-page links jump; an app screen arrives at once; no pause toggle. A deck's click builds still appear on their clicks, at once (1.5, Off)           |
| `hover-only` | No animation, keep hover effects   | off, hover full | as `never` (no entrances, transitions, camera, loops, pins, reveal or scroll effects; in-page links jump; an app screen arrives at once; no pause toggle), but every hover and press effect plays as the template designed it: the element's own hover animations (lift, tilt, zoom, fills) and the moving default hovers (a card lifts, 1.5). A viewer whose system asks for reduced motion gets `never`'s still feedback instead. Decks, the show and PowerPoint have no hover: there it is `never` |
| `system`     | When the viewer's system allows it | full or reduced | today's rule (1.5): `prefers-reduced-motion: reduce` plays the reduced level, else full motion (in the editor's shows, the app's own Motion setting first). The default                                                                                                                                                                                                                                                                                                                               |
| `always`     | Always animate                     | full            | full motion whatever the viewer's system or Motion setting asks                                                                                                                                                                                                                                                                                                                                                                                                                                       |

- **Flash safety and the pause toggle stay.** The three-flashes-a-second limit (1.5, WCAG
  2.3.1) is a property of every effect at every level (`flicker`, blink and the
  livestream flash are generated within it, and the test of every seed's luminance curve
  covers them), so `always` never passes it. An exported page or deck with continuous
  motion keeps its pause toggle under `always` (WCAG 2.2.2); under `never` nothing loops,
  so there is none.
- **A compare still drags** under every policy: the viewer moves it; it does not play by
  itself (9.13).
- **Hover only** (owner request 2026-11-03): for a site whose author wants it still but
  alive under the pointer. Acceptance: `hover only is off as never, and its page keeps the
hover group` (`animation/reduce.test.ts`), `hover only: an exported site shows everything
at once and binds its hover effects` (`export/html/runtime.test.ts`), `hover only: a card
lifts on hover, and brightens when the viewer asks for less motion`
  (`export/html/semantic.test.ts`); E2E (`e2e/web/flow-export.spec.ts`, Chromium): `with
no animation but hover effects the shop shows at once and a card plays its own hover`.

**Model.** `DocMotion.policy?: MotionPolicy` (`'never' | 'hover-only' | 'system' | 'always'`,
1.9). Absent is `system`: every existing file reads so and saves unchanged, and choosing
"When the viewer's system allows it" removes the field. The `.glad` parser keeps one of the
four values and drops any other (the rest of `motion` stays); the template validator
reports one.

**Where it applies.**

| Player                                                                | Under the policy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML export: websites, apps, designs (`pageHtml`), decks (`deckHtml`) | the level is baked into the page as the one variable the runtime reads, `MOTION` (`motionLevelSource(policy)`, `export/html/shells.ts`): `'off'` for `never` and `hover-only`, `'full'` for `always`, the `matchMedia('(prefers-reduced-motion: reduce)')` test only for `system`. A `never` page or deck carries its off timeline and leaves out what that does not use: the scroll module, the pieces with the shader and the lens, the trail and the reveal plan. A `hover-only` page carries the same off timeline with its `hover` group kept, and `HOVER` (`hoverLevelSource(policy)`): true unless the viewer asks for reduced motion, when the runtime puts the hover group back over the off level; a `hover-only` deck is a `never` deck |
| Website and app Present                                               | the export, so the same: Present shows what visitors get, also `always` on a machine that asks for reduced motion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| The show (`PresentMode`): decks, designs, videos, stories             | `policyMotionLevel(policy)` (`animation/reduce.ts`): `off` for `never` and `hover-only`, `full` for `always`, `motionLevel()` (the app's Motion setting, else the system) for `system`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| PowerPoint (export and save)                                          | `never` and `hover-only` write PowerPoint's own "Show without animation" (`presProps.xml`, `p:showPr showAnimation="0"`); `system` and `always` leave it out, as PowerPoint has no way to follow the viewer's setting. The slides keep their animations and transitions, so the choice can be undone in PowerPoint; opening a file with `showAnimation="0"` reads as `never`                                                                                                                                                                                                                                                                                                                                                                       |
| Video and animated GIF export                                         | full motion under every policy (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The Animate panel's previews, the picker's previews and thumbnails    | the editor user's own level (`motionLevel()`): they are authoring tools that show the effect being chosen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**Video and GIF keep their motion under `never`** (decision 2026-10-22). The policy
answers the viewer's setting, which a live player can read and a video file cannot: a
video plays the same frames for everyone, and an author who exports a video exports the
motion. A still video would be a slide show of final states with hard cuts, which the
PDF and PNG exports already give. The export dialog says nothing new.

**Budget** (1.8). The measured runtime (player, reduction, hooks, pieces, material,
segments, scroll) is unchanged at 14,244 bytes gzip of 14,336: the policy is one literal
in the page, and a `never` page is smaller.

**Editor.** The Animate panel's page view (nothing selected) ends with "Animation for
viewers" in every category but print (a print document shows its note; "Show effects
anyway" offers it): the four choices as radio buttons, each with one line saying what it
does; a choice is one undo step. Labels are English keys with English placeholders in the
other dictionaries until they are translated (TODO.md).

**Audit** (2026-10-22): where the level is checked, so that every template and every
export decides by `prefers-reduced-motion` unless the policy says otherwise. Templates
carry no script or motion CSS of their own; they play through these players.

| Player                                                    | How it checks                                                                                                                                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML export, page runtime (sites, apps, designs)          | `MOTION` → `reduceTimeline`; the scroll reveal runs at full only (reduced and off show everything); in-page links scroll smoothly at full only; an app screen's arrival fades at reduced |
| HTML export, deck runtime                                 | `MOTION` → `reduceTimeline`; transitions fade at reduced, none at off                                                                                                                    |
| Scroll module, hooks (parallax, hover, tilt, lens), trail | the reduced timeline: its `scroll`, `hover`, `scrub`, `pins`, `loops` and `camera` groups are gone at reduced and off, so they bind nothing                                              |
| Pieces, shader, lens, masks, segments, overlays           | the reduced timeline: each step's `gl`, `lens`, `seg`, `mask`, `ov`, `sty`, `pieces` and `parts` are gone at reduced and off                                                             |
| Drag                                                      | binds the compare at every level (the viewer's own input)                                                                                                                                |
| Pause toggle                                              | shown only while loops remain                                                                                                                                                            |
| Website and app Present                                   | the export                                                                                                                                                                               |
| The show, Animate previews, transition thumbnails         | `motionLevel()` (the show through the policy)                                                                                                                                            |
| Video and GIF export                                      | full motion by spec (the timeline is not reduced)                                                                                                                                        |

Gaps found and fixed: at the off level an app screen reached through a link with a
transition still played the reduced fade, and an exported deck's transition faded; both
now arrive at once. Neither level was reachable from an export before the policy.

Acceptance (`export/gladoffice-file.test.ts`, templates `motion-validate.test.ts`,
`animation/reduce.test.ts`, `export/html/runtime.test.ts`, `export/html/present.test.ts`,
`components/panels/AnimatePanel.test.ts`, pptx-artboard `motion.test.ts`): `a file without a motion policy reads as system and
saves without one`, `the parser keeps a valid motion policy and drops another`, `the
validator reports a wrong motion policy`, `never is off, always is full, system follows
prefers-reduced-motion`, `the policy's level keeps or drops scroll, shader and lens
steps`, `never: an exported site shows everything at once, with no loops, scroll effects
or smooth scrolling`, `never: an exported page carries no scroll, shader or lens module`,
`system: an exported site follows prefers-reduced-motion`, `always: an exported site plays
loops, reveals and scroll effects although the visitor asks for reduced motion`, `always
keeps the pause toggle`, `never: an app screen arrives without a transition`, `an exported
deck plays by its motion policy`, `Present shows a website under its motion policy`,
`designs and decks export under their motion policy`, `the show plays by the motion
policy`, `never writes PowerPoint's Show without animation, and reads back`, `the Animate
panel sets the motion policy as one undo step`, `every kind that animates offers the
motion policy`. E2E (`e2e/web/motion-policy.spec.ts`): `Present shows a website under its
motion policy`, `the show plays by the motion policy`, `the Animate panel sets the motion
policy as one undo step`, `every kind that animates offers the motion policy`.

### 9.28 Engine fixes from the round-2 (C) flagships (2026-10-22)

The engine findings of 9.25. Where 1.4, 2.x or 9.9 differs, this section is what is built.

**Character strips draw in the text's colour.** The strip of characters `flip-board`,
`odometer` and `decode` roll over a grapheme sets `-webkit-text-fill-color` as well as
`color` to the text's colour; it used to inherit the grapheme's see-through fill, so the
text was blank until it locked. The strips are the only runtime piece that hides its own
text this way (the sheen's copy is see-through on purpose, 9.20; the axis lens's spans and
the typewriter's caret keep the text's own fill).

**Loops and the camera's clip play under an element's own effects.** The browser stacks
an element's animations by when they were made, the last on top, and a loop waits on its
first frame until it starts, so a `ken-burns`, `infinite-zoom` or `mesh-drift` loop or the
page camera's frame cover (5.1) replaced the clip of an `iris`, `wipe` or `diagonal-wipe`
entrance on the same picture, which showed whole at once. Now:

- a loop plays under the element's other effects (`Step.under`): the player makes the
  loops' animations before the automatic sequence's, so an entrance or an emphasis replaces
  whatever it shares with a loop while it runs, and the loop takes over when it ends;
- the camera's frame cover on a picture that an effect of its own clips is a step of its
  own, under that effect (only the clip; the camera's move and scale still add on top), so
  the entrance's clip wins until the entrance ends and the cover's takes over from there;
  during the entrance the picture is not clipped to its frame, which its own clip mostly
  hides;
- a clip is one CSS property whatever its shape: in the sampler a later inset, circle or
  polygon replaces any earlier one, as the browser does.

Click steps were already made later than the loops and the camera, so they won already.
The rule is the engine's; auto-animate keeps planning these pairings (a picture that opens
with an iris and then drifts is a good pairing).

**Easings.** `steps(n)` (n from 1 to 99) and `flicker` are ids an element's `easing` may
name (`isEasingId`; the file reader and the template validator accept them). `flicker`
drops the effect's own eased progress to a quarter for 4 % of the run, at most 3 times a
second (`floor(2.25 × duration / 1 s)` dips, at most 3), each at a seeded place in its
own share of 10–85 % of the run; it plays as keyframes sampled at 60 fps.

**Effects.**

- `scale-in` takes `rotate` (−15° to 15°, the Animate panel's _Turn_): it turns from that
  angle as it grows.
- `halftone-develop` defaults to `linear`, so its dots read (9.19's flagships passed it).
- `pendulum` takes `fade` (the Animate panel's _Fade_): as an entrance it fades in over
  its first 400 ms instead of appearing at its full angle.
- `ink-bleed` defaults to `ease-out` (31 % covered at a fifth of its run, 68 % at half)
  instead of `ink` (74 % at a fifth), so the spread reads.
- `tape`'s default colour is a kraft tone, `#c9b07a` at 60 %, that shows on cream paper as
  on white (the old `#efe3c2` vanished on cream).

**The round-2 designers' second list.**

- `spotlight` defaults to `glide` (`reveal` had it 80 % open by 350 ms).
- `ink-roll` defaults to `linear`, a roller at an even pace (`reveal` looked finished at a
  third of the run on light pictures).
- `stamp` takes `shake` (the Animate panel's _Shake the page_): the page jolts 6 page px
  down as the stamp lands and springs back, on the stamp's own clock (`shake` keyframes,
  as `quake` with `page`).
- **A picture that arrives by `morph` has no entrance of its own.** On a page reached by
  `morph`, a picture the two pages share is already there: the morph moves it from its
  place on the page before, and that is its entrance. Its own entrance effect is skipped by
  design (the morph tween covers it, so it never shows); give such a picture an emphasis
  or a loop instead, or none. Its other elements' entrances play as usual.
- Left open, not quick: `parts-reveal` on a picture whose source is an `.svg` file (only
  inline SVG splits; the file would have to be inlined); `pattern-grow` on a single raster
  picture opens from the box's centre, so art with an empty centre shows nothing for half
  the run (start from the content's alpha centroid, or a ring); a vertical `grid-slide` on
  a full-bleed field briefly shows a sliver of the page's background; the copier `scan`
  is not built.

**Runtime.** The base runtime with every piece and the scroll module is 14,299 bytes gzip
(14,244 before), under the 14,336 budget.

**Templates affected** (counted on `packages/templates/templates`, 2026-10-22): 82 play
`flip-board`, `odometer` or `decode`; 20 pair a clip entrance with a loop (13: `ken-burns`
or `mesh-drift`) or with the camera's frame cover (7), 14 of them planned by auto-animate;
70 play `ink-bleed` and 44 `tape` with the default; 6 play `pendulum` as an entrance; 1
plays `halftone-develop` with its default easing and 1 `scale-in` with `rotate`.

Acceptance (`animation/engine-fixes.test.ts`, `animation/engine-fixes-dom.test.ts`):
`<effect>: the strips draw their characters in the text's colour while they play` for
`flip-board`, `odometer` and `decode`, `an entrance's clip wins over a loop's until it
ends, then the loop's takes over`, `an entrance's clip wins over the camera's frame cover
until it ends`, `the camera's clip plays under the element's effects; its move still adds
on top`, `loops play under the other effects of their element`, `the entrance's clip is
stacked over the loop's and the camera's; the camera's move over all`, `scale-in turns
from its rotate parameter`, `steps(n) and flicker are easings an element may name`,
`flicker dips the effect a few times, never more than 3 a second`, `halftone develop is
linear by default, so its dots read`, `pendulum can fade in as it starts to swing`, `ink
bleed spreads over its run, not all at its start`, `the default tape shows on a cream
page`, `spotlight opens gently by default`, `ink roll inks at an even pace by default`,
`stamp can shake the page as it lands`.

### 9.29 Hand-made flagships, round 2 (A) (2026-10-22)

A second hand-made template for each photography, painting and drawing family of 9.16 (and
cartographic and natural-history): a second presentation, different in subject and mostly in
language and layout, and one design piece (post, invitation, card, banner or announcement)
whose intro reads as an animated post and exports to MP4 or GIF (2.5 s budget, then still but
for one loop). Choreographed as in 9.16 with the built signatures of 9.17 and the transition
options of 9.20 (`fade` through black, `wipe` and `push` directions): the family's signature
leads on several elements a page, one hero moment a page, click steps where a presenter talks,
at most 35 % plain `rise` or `fade` a page, at most two generated masks at once. Marked
hand-made (`motion` keeps only `family`); layout, text and pictures are untouched.

| Family             | Presentation                                               | Design piece                                              | Key ideas                                                                                                |
| ------------------ | ---------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| photo-editorial    | `presentation-aiguilles-stone-briefing-g9122` (fr)         | `announcement-deepotsav-lamp-carton-g3222` (hi)           | Breathing refuge, titles gathered by `letters-converge`; checkpoints count in row by row; cut-off flips  |
| photo-aerial       | `presentation-bartoli-letterpress-year-g3117` (it)         | `card-graduate-woven-year-g5018`                          | `pull-out` off the type case; photos `drop` from the edge; a proof `pull-print`ed under a `press`        |
| photo-studio       | `presentation-yingchuan-qingbai-opening-g5347` (zh)        | `banner-orbit-marble-planetarium-g9008` (fr, low key)     | Strobe `light-sweep` and glints on the glaze, `shutter` between shots; a `spotlight` finds the marbles   |
| photo-cinematic    | `presentation-memory-pathways-g11007` (pt)                 | `invitation-leman-waterline-gala-g7239` (fr)              | Out of black, `blur-in` under `push-in`, candles `lamp-flicker`; `whip-pan` and `film-burn` cuts         |
| photo-film         | none (the flagship is its only deck)                       | `social-post-afterglow-way-home-g3375`                    | The night frame `film-develop`s, the caption is typed                                                    |
| photo-process      | `presentation-harbin-snowline-fieldnotes-g12207` (zh)      | `social-post-nagi-cyanotype-breath-g13350` (ja)           | Sun prints darken out of white paper; the fern develops; vintage `circle` irises                         |
| watercolour        | `presentation-shanghai-paper-harbor-learning-g4263` (zh)   | `social-post-maryam-sky-seven-g3316` (ar)                 | Washes bloom from wet points on pictures and colour fields; `ripple-ring` round the boat; `ripple` pages |
| gouache            | `presentation-crete-festival-field-guide-g8614` (el)       | `social-post-como-scooter-ribbon-g3377` (it)              | Matte strokes paint the fields, the colour shares and the portraits; samples painted on clicks           |
| oil-paint          | `presentation-prairie-shop-routines-g6405`                 | `card-fire-horse-ink-gift-g7152` (fr)                     | Impasto strokes; a blue band poured with `drip`; the seal `stamp`s last                                  |
| pastel-crayon      | `presentation-soil-takes-the-stage-g10369` (de)            | `social-post-local1000-teacher-appreciation-chalk-g20381` | Crayon `scribble-in` on pictures and cards; `squash-pop` numbers; the A+ stamped                         |
| ink-wash           | `presentation-ink-night-programme-g8094` (pt)              | `card-qixi-river-letter-g13166` (zh)                      | Ink bleeds, titles `inscribe`d, a sentence `scroll-unroll`s; petals fall on the Qixi card                |
| impressionist      | none (the flagship is its only deck)                       | `social-post-huellitas-adoption-route-fair-g7327` (es)    | The dog painted in `dab-in` dabs under a slow `ken-burns`                                                |
| classical-painting | `presentation-first-light-trail-g4019` (ko)                | `invitation-borgo-four-courses-g5254` (it)                | Dawn as a `spotlight` from the sun; `gallery` between designs; the candlelit table flickers              |
| quiet-minimal      | `presentation-tsuchi-te-clay-atlas-g9231` (ja)             | `social-post-unglazed-matinee-object-g11084`              | Stillness: each vessel `blur-in`s alone, words by grapheme and word, slow `glide` wipes, `fade` only     |
| pencil             | `presentation-porto-cat-at-the-table-g10209` (pt)          | `social-post-kaiho-night-section-g13369` (ja)             | `hatch-in` at changing angles, hand underlines; the spec sheet typed row by row, figures counting        |
| pen-line           | `presentation-barro-barrio-g10065` (es)                    | `social-post-altai-eagle-field-journal-g5383` (kk)        | The continuous-line drawings and every title `inscribe`d with a nib; the rings `line-boil`               |
| chalk              | `presentation-dot-casa-de-afeto-pet-adoption-g9373` (pt)   | `card-lupita-talavera-chalk-g9029` (es)                   | `chalk-write` titles, `scribble-in` pictures, chalk underlines, `eraser-wipe`; a rosette `pattern-grow`s |
| doodle-cartoon     | `presentation-paris-minou-minute-g10324` (fr)              | `banner-quebec-mains-en-fete-g10515` (fr)                 | `squash-pop` and `text-pop`, outlines `line-boil`, bars shoot out with `overshoot`, a `wiggle` each page |
| technical          | `presentation-munich-kleiner-takt-g10615` (de)             | `social-post-mug-making-steps-tl027`                      | `blueprint-build` products, `decode`d numbers, `grid-push`; the step cards inked along the arrows        |
| cartographic       | `presentation-barcelona-walking-letter-g8440` (es)         | `card-meridian-decade-map-g3008`                          | The walk drawn leg by leg with a follower on clicks; rails `route-draw`; ten years ring out              |
| natural-history    | `presentation-mexico-city-listening-courtyard-g12348` (es) | `invitation-naxos-olive-vow-g5266` (el)                   | Specimen plates: frames drawn, pictures `focus-in`, a `breeze`; stages appear as the line reaches them   |

photo-film and impressionist have only their flagship as a presentation, so they get a design
piece alone. Review strips, before and after, are in the round's review page.

Found while making them (left for the engine): `film-develop` has no `tone` (cyanotype's
`cyan` of 3.3), so the sun prints stand in with a `focus-in` from a white overexposure;
`spotlight` and `iris` with their default `reveal` easing have opened most of a wide picture
within 150 ms, so the light pool barely reads (`glide` makes it read); `count-up` does not take
a clock time such as `29:00` (`flip-board` does it); three material masks in one moment fall
back to wipes, so painted pages stagger their strokes.

Acceptance (`flagship-motion-crafts.test.ts`, block `ROUND2_A`): `<family>: <id> is hand-made,
so auto-animate skips it` for each row.

### 9.30 Nav-link states (2026-10-22)

Owner feedback: website topbar links underlined on hover, and the active page showed a
second line, a border below that underline and off the text's centre. The cause was in the
templates and the choreographer, not the export: each template drew its active page as a
line element of a fixed width under the left edge of the link's box (`active-nav`,
`nav-state-0`, … ; a text box is wider than its word, and translations change the word), and
the choreographer gave every nav link `hover-underline` as well, the active one included.
Two devices, one of them drawn beside the text instead of on it.

A nav link now carries one **nav state** (`navState` on the text element): one device for both
hover and the active page, drawn on the link's own runs, so it is centred on the text at any
length and in any language and never moves layout. The active page shows the device in full;
hover shows the same device lighter. `{ style, active?, color? }`: `color` is the device's
accent (the text colour when absent), `active` marks the link of the page it is on.

| Style     | Device                                    | Hover                       | Active                                      |
| --------- | ----------------------------------------- | --------------------------- | ------------------------------------------- |
| `pill`    | a soft rounded chip behind the word       | the chip at 16 %            | the chip filled; the text takes a contrast  |
| `invert`  | a hard square block (brutalist)           | a 2 px frame                | the block filled; the text takes a contrast |
| `capsule` | an outlined capsule (minimal)             | a hairline at 50 %          | a 1.5 px outline                            |
| `dot`     | a short centred dot under the word        | the dot at 50 %             | the dot                                     |
| `bar`     | a short centred bar under the word        | a half bar at 50 %, growing | the bar                                     |
| `bracket` | brackets either side of the word          | the brackets at 55 %        | the brackets; the text in the accent        |
| `slash`   | a slash before the word                   | the slash at 55 %           | the slash; the text in the accent           |
| `swash`   | a hand-drawn marker swash behind the word | a light swash drawing in    | a stronger swash                            |
| `weight`  | colour and weight                         | the accent colour           | the accent colour, bolder                   |
| `color`   | colour alone (quiet styles)               | the accent colour           | the accent colour                           |

- The device is CSS on the run spans (`navRunCss`, `text/nav-state.ts`): the canvas, Present,
  the HTML, PDF and picture exports draw the active page the same way. Boxes reach past the
  word with padding and an equal negative margin, marks under it with bottom padding, which
  inline layout ignores.
- Hover is CSS alone: the HTML export carries the nav-state rules (`NAV_CSS`, about 1 KB) only
  when a page has a nav state, outside the motion runtime and its budget. 160 ms, none under
  reduced motion; keyboard focus (`:focus-visible`) shows the hover.
- A link with a nav state takes no `hover-underline`: the choreographer skips it.
- A transparent text (the design critic's ground page) keeps its glyphs transparent: its
  state draws the device but never recolours the text (2026-11-01).
- PowerPoint draws the link at rest: the nav state is left out.
- Files: `navState` is dropped on open when its style is unknown, `active` is not a boolean
  or `color` is not a plain colour.

Every website's topbar links were moved to nav states (`packages/templates/tools/nav-states.mjs`):
the template's own active marker (a line or box under or behind the active link, on every
page) removed, the active link's underline, weight and colour reset to the others', and a
style chosen from the family (two per family, picked by the template id, so neighbouring
families differ; `AUTHORING.md`, Websites). The accent is the removed marker's colour when it
reads on the bar, else a palette colour that does, else the text colour.

A topbar that links to sections (`link.element`) has several links to one page. Each is a topbar link and takes
a nav state. On a page, the active one is the first, left to right, that leads to the page
itself and not to its footer section (a footer that every page repeats); a page whose links all lead elsewhere has none (2026-10-23).

Acceptance (`text/nav-state.test.ts`, `export/html/html.test.ts`): `a nav state draws its
active device centred on the runs and none at rest`, `a filled nav state takes a readable
text colour`, `a transparent text keeps its glyphs transparent in its nav state`, `the nav-state rules are exported only when a page uses them`, `a nav link
with a nav state takes no hover underline` (`animation/choreograph.test.ts`); templates:
`validate` rejects a website topbar link without a nav state or with a nav state and an
underline (`src/nav-state-validate.test.ts`: `every topbar link to a page or a section takes
a nav state`, `the active link is the first to its own page, not to its footer`).

### 9.31 Hovers that stay under the pointer (2026-10-22)

Owner complaint: an element whose hover moves it (a lift, a tilt, a scale) jitters. The
pointer near its edge lifts it, the element leaves the pointer, drops back, meets the pointer
again and lifts again. Two parts fix it: the engine keeps the hit area still, and the policy
keeps moving hovers rare.

**Stable hit area (engine).** Hover is detected on the element's unmoved box, and only the
drawing moves. Hovers are played by the motion hooks (`animation/hooks.ts`), which the HTML
export and website and app Present share (6.9: Present is the export); the editor's canvas
never plays a hover (the Animate panel's preview samples it, `sample.ts`), so there is
nothing to fix there. For every hover step whose keyframes move or scale the element (`x`,
`y`, `xp`, `yp`, `rotate`, `rx`, `ry`, `skew`, or `scale`, `sx`, `sy`, `squash` other than 1;
a press, `tap-press`, is a press and not a hover), the hooks put an empty, transparent
stand-in (`data-hover-hit`, `aria-hidden`) just before the element: the element's own box at
rest (its `left`, `top`, `width`, `height`, its own rotation and `z-index`), drawn under it.
The hover holds while the pointer is over the element or its stand-in and ends only when it
leaves both (`pointerleave` whose `relatedTarget` is neither), so the hover area is the union
of the box at rest and the box as moved, and it never changes under a pointer that stands
still. A tilt measures the pointer against the stand-in, which does not turn. A click on the
stand-in of a link follows the link (the stand-in shows the pointer cursor). Fine pointers
only: touch has no hover, so no stand-in. CSS cannot do this alone here: hovers are played by
the motion runtime (Web Animations on the element itself, fill both), not by `:hover`. The
stand-in is its own module (`animation/hit.ts`, `motionHit`), carried only by a page with a
hover that moves (`hitNeeded`), as the trail and drag modules are, so the base runtime stays
within its budget (1.8).

**Lift is capped.** `hover-lift` rises `distance` page px times the page unit (min(width,
height) / 1080), at most 6 px: a 1440-wide website rose 8 before. `distance` 0–6, default 6;
0 is the shadow deepening alone, a hover that does not move.

**Policy.** Moving hovers are discouraged everywhere. The default states do not move: colour,
fill (`hover-fill`), shadow (`hover-lift` with `distance` 0), outline, underline drawing in
(`hover-underline`, nav states 9.30), opacity, a picture zooming inside its clipped frame
(`hover-zoom`).

- Links, nav items and buttons never move on hover: a text or shape with a `link`, and any
  element with the role `nav` or `cta`. Nav takes its nav state (9.30), buttons a fill or a
  colour change (`hover-fill`).
- A large card may lift slightly (`hover-lift`, at most 6 px) or tilt (`hover-tilt`, at most
  4°), always with the stable hit area. A large card is a group with both sides at least
  200 px; a linked large card may lift (the card is not a text link).
- Everything else that took a lift or a tilt takes the shadow (`hover-lift`, `distance` 0);
  pictures take `hover-zoom`.
- The choreographer (`choreograph.ts`, auto-animate) follows this: a card (`item`) lifts or
  tilts only when it is large, else it takes the shadow; `cta` keeps `hover-fill` and `nav`
  `hover-underline` or its nav state.
- The semantic-code prompt (`export/semantic.ts`) asks for hover states that never move links,
  nav items or buttons.

`validate` rejects a template with a moving hover on a link, a nav item or a button, on any
element that is not a large card, a lift over 6 px or a tilt over 4°
(`hoverMotionProblems`, `scripts/validate-rules.mjs`); a saved document gets the same as
`motion` warnings. The catalogue was moved over by `packages/templates/tools/hover-policy.mjs`
(it replaces each moving hover with the fitting state above and is safe to run again).

Acceptance (`animation/hooks.test.ts`, `animation/batch1.test.ts`,
`animation/choreograph.test.ts`, `packages/templates/src/motion-validate.test.ts`): `a moving
hover is caught on the element's unmoved box`, `the hover holds while the pointer moves from
the element to its stand-in`, `a hover that does not move has no stand-in`, `the module is
exported only when a page has a hover that moves`, `a click on a
link's stand-in follows the link`, `hover-lift rises at most 6 px`, `the choreographer lifts
only large cards`, `validate rejects a moving hover on a link, a nav item or a button`,
`validate rejects a moving hover on an element that is not a large card`. E2E, in website Present
(`e2e/web/hover-lift.spec.ts`): `hover-lift rises at most 6 px`, `a moving hover is caught on
the element's unmoved box`, `the hover holds while the pointer moves from the element to its
stand-in`, `a click on a link's stand-in follows the link`, `a hover that does not move has no
stand-in`.

### 9.32 Hover fills under the text, and hovers that stay readable (2026-11-01)

The website QA scan (quality.md, Website template QA scan) found the hover fill drawn over the
letters: the fill layer (`data-motion-part="hover-fill"`, `MotionParts.svelte`) is absolutely
placed after the element's content with no `z-index`, so it painted over a text's glyphs, and
an opaque fill (548 websites) hid them. It also ignored the `opacity` that templates set.

- **Under the text.** The fill lies over the element's own surface and under its text, on the
  canvas, in Present and in every export alike (`ElementNode.svelte`). On a text, the element
  is its own stacking context (`isolation: isolate`), the text's box colour (`backgroundColor`)
  is painted by the element's box, and the fill sits at `z-index: -1` between the two. On a
  group, the fill stays over the group's shapes and pictures and every text inside the group
  is lifted over it (`z-index: 1`). On a shape or a picture (no text of their own) nothing
  changes: the fill lies over the element, under the texts placed after it.
- **`opacity`.** The fill is drawn at `color`'s own alpha times `opacity` (default 1).
- **Never less readable than at rest.** A hover never lowers a text's contrast below what it
  had at rest, nor under AA when the text met AA at rest (4.5:1; 3:1 for large text, WCAG):
  the web export checks each text a hover fill reaches (the text itself, a group's texts, the
  texts lying on a shape with the fill) in each colour scheme, with the fill over the colour
  behind the text (`hoverReadable`, `utils/scheme.ts`); a fill that fails moves towards that
  colour (sRGB mix, the least step that passes) and keeps its alpha. An opaque fill on a
  picture is all the letters lie on: it is measured alone (the rest taken as readable) and
  moves towards white or black, whichever reads with the text. A nav state's accent (9.30)
  is an ink on hover and is held to the same rule; an active link's chip is what its glyphs
  lie on in either scheme. The designed scheme's colours
  change only where they fail. A fixed colour clears AA by a margin of 0.25 (anti-aliased
  letters measure a little lower than their colour).
- **Underlines stay under the letters.** The scan's other hidden texts were `hover-underline`
  and `underline-draw` with `width` 1.5 or 2 (meant as px, drawn as 1.5–2 em: a band over the
  word). `width` is a share of the font size (0.06 em); a value above 0.3 is taken as px, and
  the stroke is never thicker than 0.15 em (`underlinePx`, `animation/parts.ts`).

Acceptance (`components/canvas/MotionParts.test.ts`, `utils/scheme.test.ts`): `a hover fill
lies under the text and over the text's box colour`, `a group's hover fill lies under its
texts`, `a hover fill takes its opacity`, `a hover fill that would lower a text's contrast
moves towards the colour behind it`, `an opaque hover fill on a picture and an active nav
chip read too`, `an underline's width above 0.3 is px and never over
0.15 em`.

### 9.33 Hover fills follow the rounded shape (2026-11-02)

The fill of 9.32 was a plain rectangle band: on a text that lies on a pill (a button: the
text's box is a strip across the pill, website-moonwater-lakeside-night-g32027 "Explore the
evening"), a square-cornered band showed inside the pill, and on a pill, a rounded rectangle
or a circle of its own the fill's square corners stood outside the shape.

- **Its own shape.** The fill (`MotionParts.svelte`, `hoverFillOutline` in
  `animation/parts.ts`) takes the element's outline: a pill rounds its ends (`border-radius:
9999px`), a rounded rectangle its corners (12 %), a circle is an ellipse (50 %), any other
  library shape or own path is a mask of its outline stretched over the box (a flipped one
  keeps the box), a picture its corner radius (`radius`, `circle`; a masked picture keeps the
  box), a group the outline of its ground (a shape that covers the group's box). A plain
  rectangle stays a rectangle.
- **A text on a button.** A text with `hover-fill` that lies on a button, the topmost shape
  drawn before it among its siblings that holds its box whole and holds no other text,
  picture or group (`fillGround`), has its fill drawn by that shape (`groundFillOf`): the
  fill covers the button and takes its outline, over the button's fill and under the text
  drawn after it, so it follows the button wherever CSS lays the page out. The fill element
  keeps `data-motion-part="hover-fill"` and says whose it is (`data-for="<text id>"`);
  the player finds a text's fill there when the text has none of its own (`player.ts`,
  `partNodes`; the runtime stays within its 14 KB, 14,334 bytes with this). A text with a
  box colour of its own (`backgroundColor`) keeps its own fill (it lies over that colour,
  9.32).
- **The slide stays.** The fill still comes in by its clip (`clip-path: inset(…)`) from the
  side the pointer entered the text by (`hooks.ts`); the outline is the box's own radius or
  mask, so the moving edge is straight and the corners stay round.

Acceptance (`components/canvas/MotionParts.test.ts`): `a hover fill follows its element's
rounded corners and pills`, `a text on a button has its hover fill drawn by the button, in its
shape`, `the text's hover plays the fill its button draws`.

### 9.34 Scroll fade on decoration only (owner decision, 2026-11-03)

`scroll-fade` (an element fades as the page scrolls past its band, 9.11) was everywhere:
1,909 uses in 540 website templates, on titles (994), pictures (534), body text (116),
buttons (66), subtitles, eyebrows, figures, labels and dates, and on groups that hold
content. A title or a product picture that fades while the reader is still on it reads as
broken (website-india-reuse-kit-community-g8103: the hero cut-out faded). Owner rule: a
scroll fade is for decoration only.

- **Decorative** (`isDecorative`, `packages/templates/scripts/decorative.mjs`, shared by the
  validator and the clean-up tool): an element with a decoration kind
  (`deco`, template-semantics.md, Roles); else one without a `role` that is not a text (an
  untagged shape, line or picture); a group only when every child is decorative. Never
  decorative: any element with a role (titles, body, buttons, labels, figures, dates,
  pictures, logos, sections, collections and items) and a text without one.
- **Choreographer** (7.12, `animation/choreograph.ts`): the websites' `scroll-fade` piece goes
  to the first band's largest shown element with a decoration kind (`deco`) other than
  `ground` (the band's own background) or `card` (a panel under content), on the first screen; a band without one
  gets none. It never falls back to the hero picture or the title.
- **Validator** (template-only, `scrollFadeProblems` in `scripts/validate-rules.mjs`): a
  template with `scroll-fade` on an element that is not decorative fails, naming the page,
  the element and its role.
- **Clean-up** (`packages/templates/tools/scroll-fade-deco-only.mjs`): removes `scroll-fade`
  from every element that is not decorative, keeps the element's other effects (an emptied
  `animations` goes, an `animation` that was the fade goes), drops `scroll-fade` from
  `motion.palette` when no element keeps it, writes only those bytes and reports the counts
  removed and kept by element kind. Run over the catalogue on 2026-11-03.
- The motion showcase (9.15) still demonstrates `scroll-fade` on its sample title: it shows
  what the effect does, not how a template uses it.

Acceptance (`packages/templates/src/scroll-fade-deco.test.ts`): `decoration is an element
with a kind, an untagged shape or picture, or a group of them`, `validate rejects scroll-fade
on a title, a picture, a button or a group with content`, `the clean-up removes scroll-fade
from content and keeps decoration, the other effects and the file's formatting`, `the
clean-up drops scroll-fade from the palette when nothing keeps it`; choreographer
(`animation/choreograph.test.ts`): `a website's scroll fade goes to a hero decoration, never
the hero picture or the title`.

### 9.35 Professional motion: text parameters and word swap (owner decision, 2026-11-14)

From the professional-motion audit (pro-motion item 4): kinetic type needs its own rhythm,
and a rotating word slot needs one element, not one text per word with hand-made times.

**Text parameters.** `text-rise`, `text-blur` and `text-pop` take three more parameters,
shown as range rows in the Animate panel (`catalogue.ts`), each absent meaning today's look:

| Parameter | Meaning | Range | Default |
|---|---|---|---|
| `stagger` | ms between one segment's start and the next | 0–500 | `text-rise`: 90 by line, 60 by word, 24 by grapheme; `text-blur` 60; `text-pop` 50 |
| `distance` | how far each segment travels, % of its own height | 0–300 | `text-rise` 115; `text-blur` and `text-pop` 0 |
| `blur` | px of blur each segment starts with, sharp at its end | 0–40 | `text-blur` 10 (its existing parameter); `text-rise` and `text-pop` 0 |

The stagger still shrinks so the last segment starts within the run (as now). Reduced motion
and PowerPoint are unchanged. The blur is the filter cost `text-blur` already has (its budget
of 12 blurred segments at once applies to all three). In the video export blurred segments are drawn by
the player frame by frame, as `text-blur`'s always were; unblurred ones stay cut from glyph
pictures. The stagger's default depends on the split, so the registry holds none for it:
the Animate panel shows the split's default (`effects/text-stagger.ts`, from the effects' own
numbers) and follows a change of the split; a stagger set back to it is removed.

**Word swap** (`word-swap`, entrance, label "Word swap", group text). One text element
shows several words in turn in the same place, each leaving upwards through a mask while
the next rises in, and ends on the element's own text.

- `words`: the words shown before the element's own text, separated by `|` (at most 12
  words and 200 characters; empty: the effect is a `text-rise`). So a slot "Ideas →
  Brands → Stories" is a text "Stories" with `words` "Ideas|Brands", and every static
  export, PowerPoint and print show "Stories" (1.6).
- The run is split evenly between the words and the element's text. The first rises in
  at the start; each change is a swap of `swap` ms (default 300, 100–1000): the old word
  rises out with `leave` while the new one rises in with the step's easing (`reveal`).
  With `split: 'grapheme'` each word's graphemes swap `stagger` ms apart (default 24);
  else the word moves as one.
- Each word is laid out as the element's text (its style, box and alignment); a longer
  word wraps as the text would. The mask is the text box.
- Default duration 2400 ms; reduced motion: a fade in of the element's own text; PowerPoint:
  fly in of the element's own text (lossy, listed); video: exact.
- The Animate panel shows `words` as a text field ("Words before the text, separated by a
  vertical bar": a `|` in a dictionary key marks its context, i18n.md), `swap` as a range and the split choice; the field is a new `text` parameter control
  (`ParamSpec` `control: 'text'`; its `max`, 200, is the field's `maxlength`). Each change
  of the words, the swap time or the split is one undo step.

Acceptance (`animation/effects/text-params.test.ts`, `animation/effects/word-swap.test.ts`,
`components/panels` tests): `stagger sets the time between segments`, `distance sets how
far a segment rises`, `blur starts each segment blurred and ends sharp`, `absent parameters
keep today's look`, `word swap shows each word in turn and ends on the element's text`,
`word swap with no words is a text rise`, `a static export shows the element's own text`,
`the Animate panel shows the words field for word swap`, `the panel's stagger default is the
split's`, `the words field is limited to 200 characters`, `stagger shows the split's default
when absent`, `word swap edits its words, swap time and split, each as one undo step`.

### 9.36 Nothing shows before an entrance starts (2026-11-14)

Found in the pro-motion proof reels: a `decode` label showed scrambled characters ("8RGV
7AY") in the MP4 from its scene's start until its step began, and round-capped draw-ons
left a dot before they drew. In the player (preview stage, present mode, HTML export) both
were hidden; the faults were in the video export and in the stroke's dash.

- **Video export.** A layer the player draws (a sampled layer: text segments, strips,
  strokes drawn along their length, overlays) waits for an entrance at the entrance's first
  frame only while its element is shown already (an entrance after an earlier one). Before
  an element's first entrance, or its group's, the layer is not drawn, as the player hides
  it (`pageOps`, the sampler's `visible`). This was the one cause for `decode`,
  `flip-board`, `odometer`, `text-blur`, `letters-converge` (split), draw-ons and the
  other effects the player draws; effects drawn from glyph pictures (`text-rise`,
  `text-pop`) were already hidden.
- **Dash.** A stroke draws with `stroke-dasharray: L 2L` and an offset from `1.01 L` to 0.
  Undrawn, the dash ends before the path's start: a dash ending exactly on it has no length
  but still paints a round or square cap's dot. The long gap hides the rest of a stroke
  whose length came out short instead of drawing a second dash on it.
- **Arcs.** `pathLength` and `pathPoints` (effects/path.ts) follow an SVG arc, `A`, along
  its ellipse (SVG 1.1, F.6.5), flattened as curves are. Before, an arc went straight to its
  end, so a circle written with arcs measured about 64 % of its length and its remainder
  drew as stray dashes before the start; routes along arcs now keep their follower's pace.

Acceptance (`export/video/before-start.test.ts`, `animation/draw-on.test.ts`,
`animation/before-start-dom.test.ts`): `decode shows nothing before its step starts`,
`%s (%o) shows nothing before its step starts`, `a round-capped draw-on is not drawn before
it starts`, `a second entrance still waits at its first frame, drawn by the player`, `a
round-capped draw-on paints nothing before it starts`, `an arc path draws no dashes before
its start`, `a length measured short still shows no second dash before the start`, `%s:
hidden with its strips until its step starts, shown from then on`.
