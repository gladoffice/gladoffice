<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: Custom motion extras

Part of [motion.md](../motion.md). Motion craft round 2 (2026-11-15), from the Remotion study's
list of small engine features (the study's REPORT 4.2): the turns, drifts and bounces that
professional motion pieces use and that Custom motion (`keyframes`, docs/spec/video.md, 5,
Keyframes effect) could only fake with many compensating keyframes. Applies to every
document kind; written for videos.

## 12. Custom motion extras

### 12.1 What it is for

- **Pivot**: a tilted arrival, a seesaw, a swinging sign, a lid or a door turns about an edge
  or a corner, not about its centre.
- **Noise**: a floating or tethered subject, a handheld camera, an end card that stays alive
  (the study: the best pieces are never still for more than about 1 s, and ours froze for
  2-4 s at the end). It adds to the element's other motion instead of replacing it.
- **Path orient**: a rocket, a plane, a fish or an arrow faces where it flies.
- **3-D turns and squash in keyframes**: card flips and fans, a squash on landing.
- **Custom springs, back and elastic**: fine control of the few moves that bounce.

Every extra is computed in the effect's own frame (`keyframesAt`, the path's keyframes, the
easing functions), so every renderer that plays a frame plays it unchanged: the player and
the HTML export, the sampler (`gladoffice render`, the motion checker), the MP4/WebM export
and the HyperFrames writer. The Remotion writer lists what it lists today (13).

### 12.2 Pivot (`params.origin`)

- A Custom motion step's `params.origin` is the point its turn, scale and shear keep still:
  text `"x y"`, two numbers in % of the element's own box (`"0 100"` the bottom-left corner,
  `"50 0"` the top middle, `"50 -40"` a point above the box, a swing's hook), each
  −1000–1000. Absent, or `"50 50"`: the centre, as before.
- The effect adds the move that keeps that point where it is to each frame's `x` and `y`:
  for the pivot `d` from the box's centre (in the element's own axes, so it turns with the
  element's own rotation `ρ`), `x, y += R(ρ)·d − M·d`, with
  `M = R(rotate) · diag(scale·sx, scale·sy) · R(ρ) · diag(cos ry, cos rx) · skew(skewX, skewY)`,
  the order the player composes them in. A 3-D turn is counted flattened, as the video export
  draws it; the player's perspective may shift the pivot by a few px on a large turn.
- The keyframes' own `x` and `y` move the pivot with the element; the keyframe lane shows and
  edits the keyframes as written.

### 12.3 Noise (`params.noise`, `noiseTurn`, `noiseHz`, `seed`) and additive steps (`params.add`)

- `noise` (px, 0–1000) and `noiseTurn` (degrees, 0–180) are the largest drift in x and y and
  the largest turn the step adds to its own keyframes; `noiseHz` (0.05–10, default 0.7) is
  how many wobbles a second; `seed` (an integer 0–4294967295; absent: the element's own seed)
  picks the pattern. Two elements with the same seed and numbers drift as one.
- The drift is smooth seeded value noise (`random.ts` `valueNoise`, two octaves), a pure
  function of the step's time in seconds: the same frame everywhere, at any frame rate. It
  eases in over the first and out over the last `min(10 %, 400 ms)` of the run, so the step
  starts and ends on its keyframes.
- `params.add: true` makes the whole step additive: its `x`, `y` and `rotate` add to the
  element's other steps and its `scale` multiplies (the camera's composition, `combine` and
  Web Animations `composite: 'add'`); any other property it names is dropped (the validator
  reports it). An additive step plays on top of the steps that start with it: the player
  makes it after the others of its group (the automatic sequence, a click) and the sampler
  combines it after them, whatever their order. Without `add` the noise moves the step's own
  keyframes, which replace the element's other steps as before.
- A handheld hold: `{ "effect": "keyframes", "at": 0, "duration": <the scene>, "params": {
"kf": "[{\"offset\":0}]", "add": true, "noise": 6, "noiseTurn": 0.6, "noiseHz": 0.5 } }`
  on the subject or the camera group.

### 12.4 Path orient (`params.orient`, `facing`)

- A motion path (`effect: "path"`) with `params.orient: true` turns its element along the
  path's tangent: each of its keyframes gets a `rotate` of the heading (from the point
  before to the point after; at the ends the one neighbour) minus `params.facing`, the
  direction in degrees the drawing points at rest (0 to the right, the default; −90 up; 90
  down; 180 left). Headings unwrap, so a loop turns on instead of spinning back; a point that
  does not move keeps the heading before it.
- The turn holds with the path's end, as its move does.

### 12.5 3-D turns and squash in keyframes

- New keyframe fields `rx`, `ry` (a turn about the x or y axis in perspective, degrees,
  −3600–3600, rest 0) and `sx`, `sy` (a factor on the width or the height alone, 0–100,
  rest 1), interpolated as the other numbers. They are `MotionFrame`'s own fields: the player
  writes them (rx, ry in `transform`, sx, sy in `scale`), the video export draws them (a
  3-D turn flattened, as it draws every turn), `frameCss` writes `sx` and `sy` in `scale` (it
  wrote only `scale` and `squash`) and the HyperFrames writer carries them.
- `perspective` (owner request, 2026-11-25: 3D moments in decks on ordinary text, pictures
  and shapes): the distance in px from the viewer to the element's plane that `rx` and `ry`
  turn in, 200–20000, rest 1600 (the depth every turn had before), interpolated as the other
  numbers. Small is strong (a card flipping close to the eye at 600), large is nearly flat.
  It is the frame's own `pz`, so every renderer that draws a turn already reads it: the
  player and the HTML export write `perspective(<pz>px)` before the turn, as for the built-in
  3-D effects (card flip, turntable, unfold); the video export draws the turn flattened, so
  `perspective` changes nothing there; PowerPoint gets no Custom motion step (`pptx: null`):
  the element stands as it is and the export notice lists the step (decision 2026-12-31; a
  motion path with no path of its own plays there as a slide to the right). `perspective`
  names nothing without `rx` or `ry` and is not additive (an additive step drops it). Only the numbers change: there is no new effect,
  element or script, and the element stays an ordinary text, picture or shape.
- A depth parallax is the page camera's (`depth-parallax`, motion.md 9.7) on the elements'
  depths; a tilted entrance, a title turning in and a card flip are Custom motion steps
  with `rx`, `ry` and `perspective`; a deck uses them as a few strong moments, not on every
  element (AUTHORING.md, Motion recipes).

### 12.6 Custom springs, back and elastic

Three easing forms beside the named set (1.4), each accepted wherever an easing is: a step's
own `easing`, a keyframe's `ease`, the file reader and the template validator (one rule in
`template-rules/motion-rules.mjs`, as `cubic-bezier`):

- `spring(ζ,ω)`: the closed-form damped spring of 1.4 with damping ratio ζ (0.05–4) and
  natural frequency ω (1–100 rad/s), mapped onto the segment or the step's run (it reaches
  its settle time `6.9 / (ζω)` at the end). `spring(0.45,10)` is `spring-bouncy`.
- `back(s)`: overshoots by `s` (0–10; 1.70158 is about 10 %) and comes back,
  `1 + (s + 1)(p − 1)³ + s(p − 1)²`.
- `elastic(n)`: settles with `n` decaying wobbles (0.5–20), `1 − 2^(−10p) · cos(2πnp)`,
  1 at the end.

CSS has none of them: the player and the HTML export sample them (`runtimeEasing`'s
`linear()` stops, as for the named springs).

### 12.7 AI and templates

- No new ops: `guide("design", "animation")`'s keyframes and path notes list the fields and
  the three easings; the MCP tool descriptions do not change.
- The template validator reports, as errors naming the field: an `origin` that is not two
  numbers in range, `noise`, `noiseTurn`, `noiseHz` or `seed` out of range or not numbers,
  `add` that is not a boolean, an additive step whose keyframes name anything but `x`, `y`,
  `rotate`, `scale` and `ease`, `orient` that is not a boolean and `facing` out of range.
- `packages/templates/AUTHORING.md` (Motion recipes for video) and the `video-motion` guide
  give one line each.

### 12.8 Acceptance

- `animation/effects/keyframes-extras.test.ts`: `a pivot keeps its point still while the
step turns`, `a pivot keeps its point still under scale and the element's own rotation`,
  `noise is seeded, smooth and starts and ends on the keyframes`, `an additive step adds to
the element's other steps whatever their order`, `an additive step drops what it cannot add`,
  `a path with orient turns along its tangent`, `keyframes sample rx, ry, sx and sy`,
  `frameCss writes sx and sy as the player does`, `the guides name the extras`,
  `keyframes sample perspective as the frame's pz and the player writes it before the turn`,
  `an additive step drops perspective`.
- `packages/templates/src/motion-validate.test.ts`: `the validator checks keyframe
perspective`.
- `animation/motion.test.ts`: `spring, back and elastic easings are accepted and shaped`.
- `animation/player.test.ts`: `an additive step is made after the others of its group`.
- `packages/templates/src/motion-validate.test.ts`: `the validator checks the Custom motion
extras`.

### 12.9 Colour keyframes (`fillColor`, `strokeColor`, `stopColors`)

From the OpenMotion dissection (gap 8: a toggle going grey to amber, a foil's hue, a sheen
over a card); before this they were faked with stacked copies cross-faded by opacity.

- Three keyframe fields of Custom motion, beside the numbers: `fillColor` and `strokeColor`,
  a colour each, and `stopColors`, a list of colours, one per stop of the element's own
  gradient fill in the order the stops lie along it (by offset), as many as it has. A colour
  is hex: `#rgb`, `#rrggbb` or `#rrggbbaa`; anything else is dropped by the parser and
  reported by the template validator.
- What they paint:
  - a shape: `fillColor` its solid fill, `strokeColor` its solid outline, `stopColors` the
    stops of its gradient fill (a list of another length than its stops is ignored);
  - a text box: `fillColor` its text colour (a run with a colour of its own keeps it);
  - a line or a connector: `strokeColor` its line and its end caps;
  - anything else, a field the element has no paint for (a picture fill, a pattern, a
    gradient outline, a gradient where `fillColor` is named) and a By Paragraph step: the
    field is ignored, and the guide says so.
- Interpolation: in OKLab, the alpha linearly. OKLab, not linear light, because a fade
  between two colours should pass through colours of even perceived lightness and keep
  its hue (grey to amber through a warm grey, not a muddy brown or a washed-out pink) and
  because it is what CSS `color-mix(in oklab)` and the scheme maths (`utils/ramp.ts`) use;
  linear light keeps physical brightness, which suits light, not paint. A colour between
  two keyframes that falls outside sRGB loses chroma only (`ramp.ts oklchToHex`).
- Like the clip shapes, a colour has no rest: before the first keyframe naming it and after
  the last the nearest one holds. So name the element's own colour at offset 0 to start
  from it.
- The frame carries each colour as sRGB numbers (`MotionFrame` `fc`, `sc`: `[r, g, b, a]`,
  0–255 and 0–1; `gc` four numbers a stop), computed by the effect in OKLab at every
  sampled keyframe; the compiled step carries the element's own colours (`Step.paint`) so
  every renderer finds the same nodes: those whose `fill` or `stroke` attribute is the
  element's own colour (a line's caps by either), the text box whose style sets it, the
  `stop`s of the gradient its outline fills with.
- Renderers, all from the sampler's numbers:
  - the player and the HTML export animate CSS `fill`, `stroke`, `color` and `stop-color`
    on those nodes, on the step's clock;
  - the MP4/WebM export paints a plain shape or line (the ones whose drawing strokes it
    strokes itself: editors/design-animation.md, Strokes drawn on natively) in its colour of
    the moment, whatever the number of colours (`LayerMeta.recolour`, 2026-12-31: a slow sky
    passed 64 colours and cost over 1 s a frame). Any other layer, a shape whose own
    colour is fully see-through and one in a see-through group is drawn from a picture captured once per colour it shows
    (8-bit, as the boil captures once per frame); more than 64 colours in such a layer: it
    is drawn as the player shows it while it has them;
  - the HyperFrames writer carries `fill`, `stroke` and the text colour as CSS keyframes
    on the same nodes; gradient stops are left out (the notice names the element);
  - the Remotion writer leaves colour out and its notice names the element;
  - static exports (PNG, PDF, PPTX, SVG, a still HTML) draw the element in its own colours,
    as they draw every keyframe field at rest (motion.md 1.6).
- The template validator accepts the three fields (a hex colour, a list of hex colours) and
  refuses them in an additive step.

### 12.10 Linked values (`params.link`)

From the dissection (gap 6: gears meshing by their teeth, eyes that follow a card, a glint
that follows a turn): one keyed value that several elements read.

- A Custom motion step's `params.link` is JSON text of `{ "<field>": { "from": "<id>.<field>",
"ratio": <number>, "offset": <number> } }`: during the step, its `<field>` is the source
  element's sampled `<field>` times `ratio` (default 1, −1000–1000) plus `offset` (default 0,
  ±100000), whatever its own keyframes say for that field. Fields, on both sides: `x`, `y`,
  `scale`, `rotate`, `opacity`, `rx`, `ry`, `sx`, `sy`, `blur`, `saturate` and `bright` (the
  frame's name for a keyframe's `brightness`).
- It is resolved when the timeline is built: the source element's own steps are sampled
  (the sampler, the source alone) at every keyframe of the linked step and written into it,
  so the player, the sampler, the video export and the HyperFrames writer play the same
  numbers. The source's value is its own steps' (not its group's or the camera's). A
  linked step without keyframes of its own gets them at 60 a second; a pivot (`origin`) is
  worked out from the step's own keyframes, so a linked turn is about the centre.
- One level only: a step whose source is itself linked, a link to its own element, an
  unknown element or field are ignored, and the template validator refuses them by name.
  A linked step in a click group reads a source in the same group; elsewhere it reads the
  source's automatic sequence, loops and camera steps.

### 12.11 Acceptance (12.9, 12.10)

- `animation/effects/keyframes-colour.test.ts`: `the parser keeps hex colours and drops the
rest`, `colours mix in OKLab (#3a3f4c to #ffb04a at the midpoint)`, `a colour holds its
nearest keyframe before the first and after the last`, `stopColors mix per stop`,
  `colour keyframes are deterministic`, `the compiled step carries the element's own
colours`, `fields the element cannot paint are dropped`, `the sampler gives the colour at
a moment`, `the static state draws the element's own colours`.
- `animation/player.test.ts`: `colour keyframes animate fill, stroke, text colour and stops
on the element's own nodes`.
- `export/video/scene.test.ts`: `a colour step's layer is drawn from the picture of its
colour at that frame`, `past 64 colours the layer is drawn as the player shows it`, `a plain
shape or line is painted in its colour by the compositor, however many it shows`.
- `export/hyperframes/write.test.ts`: `colour keyframes become CSS fill and color tracks`,
  `gradient stop colours are listed as left out`.
- `export/remotion/write.test.ts`: `colour keyframes are listed as left out`.
- `animation/link.test.ts`: `a linked rotate follows its source times the ratio (gears at
−2)`, `a link with an offset`, `links are deterministic`, `a chained, self or unknown link
is ignored`, `the player and the sampler play the linked numbers`.
- `packages/templates/src/motion-validate.test.ts`: `the validator checks colour keyframes
and links`.
- `agent/video-guide-gaps.test.ts`: `the keyframes guide names every field the parser keeps`
  (now with the colours), `the keyframes guide names params.link and its fields`.

### 12.12 Steps in sequence on one element

A step shows its first frame before it starts (fill-mode both), so a later keyframes step that
named a field an earlier step of the same element moves used to override that step for its
whole run (the 20 s fast-cut film, 2026-11-21: a note's drop against its sort, a mascot's drop
against its hop). Now an emphasis step that moves only fields an earlier-starting step of its
element already moves is **in sequence** (`Step.fwd`, `animation/sequence.ts`, set when the
timeline is built): it waits at the earlier step's frames and takes over when it starts. The
player fills it forwards only, the sampler (and so the video, HyperFrames and frame exports)
leaves it out until it starts. Additive steps, steps with parts, segments or pieces, and
entrances keep fill-mode both. A step that moves a shared field and also a field no earlier
step moves keeps fill-mode both (it must show its new field's first frame); `addAnimation` and
`setAnimation` then warn, naming the shared and the new fields and the remedy (only the earlier
step's fields, or the new field in a step of its own or on a wrapper group). The keyframes
guide says so.

Acceptance (`animation/effects/keyframes-sequence.test.ts`): `a later step on the same field
does not override an earlier one before it starts`, `a later step that also moves a new field
still shows its first frame before it starts`, `the player fills a step in sequence forwards
only`, `addAnimation warns when a step would show its first frame over an earlier step`.

### 12.13 Editing a 3D turn in the Animate panel (owner-approved fix, 2026-11-26)

A UX probe of two templates (the jar's turn in `presentation-mehrweg-im-viertel-astra40`, the
light field in `thessaloniki-shelter-friends-astra150`) found a 3D turn that no one could edit:
the panel showed a Custom motion step's Duration, Delay, Sound and Preview and nothing of its
angle, depth or hinge.

- **A 3D turn step** is a Custom motion step with at least one keyframe whose `rx` or `ry` is
  not 0 (`animation/turn3d.ts` `isTurn`). The step may move, scale, fade or tilt as well
  (the templates' do: `y`, `scale`, `opacity`, `rotate`); the three controls write only
  `rx`, `ry`, `perspective` and `params.origin`, so everything else stays as written.
- **Three parameters**, drawn by the panel's own parameter controls (`MotionParams`, so a
  range is a slider with its number and a choice a select), after Delay and Sound and before
  Preview, with `data-param` `turn`, `depth` and `hinge`:
  - **Turn** (°, 5–360, step 1): the largest `|rx|` or `|ry|` of the keyframes. Setting it
    multiplies every `rx` and `ry` of the step by new ÷ old, so signs, the curve and the
    other fields stay and the first keyframe's turn becomes the new angle.
  - **Depth** (px, 300–5000, step 50): the `perspective` the step turns in (small is strong,
    a card close to the eye; 12.5): the first keyframe that names one, else 1600 (the rest).
    Setting it writes that `perspective` on every keyframe; 1600, the rest, removes it from
    all of them.
  - **Hinge**: the point the turn keeps still, a select of the five points the 3D recipes use,
    `params.origin` in % of the box: Center `50 50` (the rest: no `origin`), Top `50 0`,
    Bottom `50 100`, Left `0 50`, Right `100 50`. An `origin` that is none of them
    (`50 -40`, a hook) shows as one more option, Custom, selected, so nothing is lost by
    opening the step; picking another point replaces it. These are values of `origin`, not
    new hinge presets.
- **One undo step each.** Each change rewrites `params.kf` (and `params.origin` for Hinge) of
  the edited step in one edit of the selection's effects, as every parameter does, and plays
  the step on the canvas. The values are the ones the AI and the CLI write with
  `setAnimation` (`params.kf`, `params.origin`; guide keyframes), so no op is added.
- **Card flip's Depth**: `card-flip` gets `params.depth` (× the card's longer side, 1–10, step
  0.5, default 4, shown as `4 ×`): its `pz` is `round(depth × max(width, height, 1))`; the
  default is the value it always had, so a document without `depth` plays as before. It is a
  registry default and a catalogue parameter (`animation/catalogue.ts`), listed in the
  animation guide's notes for the AI (`ANIMATION_NOTES`) and checked by the template
  validator as any parameter.
- **Where the code lives**: the three rows and the helpers in `animation/turn3d.ts` (pure,
  DOM-free: `isTurn`, `turnValues`, `withTurn`, `withDepth`, `withHinge`, `HINGES`) and the row
  in `animation/catalogue-turn.ts`, drawn by `components/panels/animate/EffectTiming.svelte`;
  the panel's parameter writer sends these three keys of a Custom motion step to `turn3d.ts`.

Acceptance: `animation/turn3d.test.ts`: `a step with a turn is a 3D turn step; one without is
not`, `Turn multiplies every rx and ry and keeps signs and the other fields`, `Depth writes
perspective on every keyframe and the rest removes it`, `Hinge writes origin and the centre
removes it; an unknown origin is kept as Custom`, `Turn, Depth and Hinge read back what they
wrote`; `animation/step-name.test.ts`: `a 3D turn step is named 3D turn, any other Custom
motion`, `its kind follows its opacity: Entrance, Exit or Emphasis`;
`components/panels/AnimatePanel-3d.test.ts`: `a 3D turn step shows Turn, Depth and Hinge
before Preview`, `Turn, Depth and Hinge are each one undo step`, `a Custom motion step
without a turn shows no 3D parameters`, `Card flip's Depth changes its perspective`;
`animation/batch2.test.ts`: `card-flip's depth sets its perspective as a multiple of the
card's size`; E2E (`e2e/web/animate-3d.spec.ts`, Chromium): `Turn, Depth and Hinge edit a 3D
entrance and undo`.
