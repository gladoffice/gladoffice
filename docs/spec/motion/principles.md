<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: principles

Part of [motion.md](../motion.md).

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
| `steps(n)`  | holds, as CSS `steps(n, end)`, sampled effects too; n 1 to 99   | Dissolves, choppy windows, pixel effects                 |
| `on-twos`   | time quantised to 12 fps (`on-threes`: 8 fps), over any easing  | Stop-motion, hand-drawn, cut-out, kitsch                 |
| `flicker`   | seeded pattern of dips over a base easing (never > 3 flashes/s) | Neon, candle, CRT, livestream flash                      |

A step's own `easing` may also be a custom curve `cubic-bezier(x1, y1, x2, y2)` (four
numbers, x1 and x2 in 0–1 as CSS takes them), as a keyframe's `ease` may (2026-11-15:
before, the template validator rejected it and the file reader dropped the whole step
without a word). The file reader drops an easing it cannot play and keeps the step, as it
drops a bad `at`; the template validator reports it as an invalid animation. Acceptance
(`animation/motion.test.ts`, `export/gladoffice-file.test.ts`,
`templates/src/motion-validate.test.ts`): `a step's easing may be a cubic-bezier, as a
keyframe's`. Custom springs `spring(ζ,ω)`, `back(s)` and `elastic(n)` are accepted the same
way (motion/custom-motion-extras.md, 12.6).

**Springs** are closed form, never simulated step by step, so any frame can be computed on
its own: `x(t) = 1 − e^(−ζωt) · (cos(ω_d t) + (ζω / ω_d) · sin(ω_d t))`, `ω_d = ω·√(1 − ζ²)`;
the effect's duration is the settle time `6.9 / (ζω)` (within 0.1 %), rounded to 10 ms.
Presets: `spring-gentle` (ζ 0.85, ω 8 rad/s, about 1.0 s), `spring-bouncy` (ζ 0.45,
ω 10, about 1.5 s, two visible bounces), `spring-snappy` (ζ 0.7, ω 18, about 0.55 s).
The decay envelope is at 0.1 % at the settle time; the position is within 0.2 % and the
last frame snaps to rest. A spring named as an element's `easing` is fitted to the
element's duration (an effect whose default easing is a spring defaults to its settle
time). CSS has no spring: the browser plays keyframes sampled at 60 fps, one keyframe a frame
for a step of up to one minute (at most 3,600; a longer step is sampled more coarsely). `on-twos` and
`on-threes` step the effect's own easing; the browser plays one keyframe per held frame
with `steps(1, end)` between them. They are a step's easing only: inside a keyframes step's `params.kf` a keyframe's
`ease` of `on-twos` or `on-threes` is refused by the agent ops, and use `steps(n)` there
(video.md, 5, Stepped eases in a keyframe; 2026-11-19). Runtime pieces that play beside the keyframes (the
overlays of `torn-reveal` and `colour-in`, the letter spacing of `track-in`, the backdrop
blur of `glass-focus`, odometer columns, axes) keep the element's timing through a CSS
`linear()` easing (`runtimeEasing`: a spring sampled 40 times, stepped time held for each
frame); a browser without `linear()` plays them linearly (2026-10-22 review).
Squash and stretch (`squash-pop`) derives scale from the spring's velocity:
`sy = 1 − k·v`, `sx = 1/sy`, `k` 0.08 by default, so volume is kept.

### 1.5 Reduced motion

- The player reads `prefers-reduced-motion` and the app's own setting (Settings, Motion:
  follow system / full / reduced / off; stored like the theme, in
  `localStorage['gladoffice.ui.motion']`; `motionLevel()` in `animation/reduce.ts`). Its
  control is in the Settings dialog (shell.md, Settings › Motion; 2026-11-20); exported
  HTML follows the system setting. Video and GIF export do not follow either: a video always carries the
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
- **Living Photo is the exception** (owner decision, 2026-11-19): a `living-photo` loop is
  not bounded. In Present, the show and every other live player it loops for as long as its
  page is shown; other loops on the same page keep the 5 s rule. Since it never ends, an
  exported page that plays it live counts as endless motion and gets the "Pause motion"
  toggle (WCAG 2.2.2); reduced motion still shows its still. Acceptance
  (`animation/bounded.test.ts`): `a living photo loops as long as its page shows while
other loops rest after five seconds`.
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
