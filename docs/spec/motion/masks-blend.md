<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: element masks and blend modes

Part of [motion.md](../motion.md). Motion craft round 2 (2026-11-15), from the motion study's
list of what the engine could not do (one element masking another, no blend modes). Applies
to every document kind; written for designs and videos (`.glad`).

## 10. Element masks and blend modes

### 10.1 What it is for

- **A shaped window**: a group (or any element) cut to a circle, an ellipse, a rounded
  rectangle or a polygon that does not depend on what is inside it. The group's children move
  under the window; the window itself can move, grow and change shape in keyframes. An iris
  opening from any point, a window travelling over a fixed next scene, a split screen with a
  slanted or shaped edge.
- **Blend modes**: light leaks and glows (`screen`, `lighten`, `color-dodge`), duotones and
  print looks (`multiply`, `darken`), contrast washes (`overlay`, `soft-light`), plus the rest
  of what CSS `mix-blend-mode` and canvas `globalCompositeOperation` share by the same names.

### 10.2 Document fields

On every element (`ElementBase`, `animation/clip-shape.ts`):

- `clipShape`: exactly one shape, in the element's drawn box (it moves, turns and scales with
  the element; on a group it clips every child, and the children's own moves happen under it).
  The **drawn box** is the element's box grown on every side by its **outset**, what it draws
  outside its box (`clipOutset`, `animation/clip-shape.ts`): the largest of half a shape's or a
  line's stroke, its glow's `size` and an outer shadow's larger offset plus its blur, in page px,
  rounded up; a group's outset is 0 (video-gaps item 6, 2026-11-18). So `inset: [0, 0, 0, 0]`
  shows the whole stroke, glow and shadow, a wipe from `[0, 100, 0, 0]` uncovers them with the
  shape, and a window group's `inset(0)` still clips its photo to the group's box (10.5). The
  same holds for a keyframes clip (10.3). All shapes are measured in the drawn box:
  - `{ "circle": [r, cx, cy] }`: a circle, `r` in % of the box's diagonal ÷ √2 (CSS
    `circle()`: 50 touches the sides of a square, 71 its corners, 142 covers the box from any
    corner), 0–200; centre `cx`, `cy` in % of the box, −100–200.
  - `{ "ellipse": [rx, ry, cx, cy] }`: `rx` in % of the width, `ry` of the height, 0–200;
    centre as above.
  - `{ "inset": [top, right, bottom, left], "round": px }`: a rectangle, each side 0–100 % in
    from the box's edge; `round` (optional) the corner radius in page px, 0–10000.
  - `{ "polygon": [x0, y0, x1, y1, …] }`: 3–16 points, each coordinate −100–200 % of the box.
- `blend`: `multiply`, `screen`, `overlay`, `soft-light`, `hard-light`, `darken`, `lighten`,
  `color-dodge`, `color-burn`, `difference`, `exclusion`, `hue`, `saturation`, `color`,
  `luminosity` or `plus-lighter`; absent is normal. `plus-lighter` is additive light (each
  channel the sum of the two, capped at full): overlapping red and green beams make yellow,
  overlapping rays brighten towards white (video-gaps item 2, 2026-11-18). CSS draws it as
  `mix-blend-mode: plus-lighter`, the compositor as canvas `lighter`; a browser without
  `plus-lighter` shows the element unblended on the canvas, the MP4/WebM export always adds. Not on groups (a group's parts would blend with each other
  in the export and as one picture in CSS). The element's opacity applies first, then the blend.
  The editor has no blend control (the field is set by the design ops); owner decision
  2026-11-18 adds video-gap controls only to existing places, so `plus-lighter` gets none.

Rendering: the page renderer (`ElementNode`) writes `clip-path` and `mix-blend-mode` on the
element's box. An element with an outset gets the outset as its CSS `margin`, its `left` and
`top` moved out by as much (its border box stays where it was), and every clip writer (the
renderer, `frameCss`, the player, the HyperFrames writer) writes the shape with the
`margin-box` reference box, so the shape is measured in the drawn box; without an outset the
margin box is the border box. In the responsive site export's flowing layout (flow.ts) the
margins are the layout's: a placed element's clip is measured in its plain box there, a
flowing child's reaches into its layout margins. So the editor canvas, Present, the video preview, the HTML export, PNG and the
PDF's page picture, `gladoffice render` and the HyperFrames export show them. The MP4/WebM
export draws them in its compositor (10.5). SVG, PowerPoint, Word and Remotion exports leave
them out (later).

A blend mixes with what CSS paints behind the element inside its stacking context. A group
that is clipped or animated is one, so a blended element inside it mixes with the group's own
parts only in the preview, while the export mixes it with everything below. Keep blended
elements at the page's top level or in a still, unclipped group; the validator warns (10.6).

### 10.3 Keyframe fields

The `keyframes` effect (docs/spec/video.md, 5, Keyframes effect) animates the clip:

- New keyframe fields `circle`, `ellipse`, `polygon` (as in `clipShape`, the same ranges) and
  `round` (px, with `inset`). `MotionFrame` carries `ellipse` (`[rx, ry, cx, cy]`) and `round`
  beside its `inset`, `circle` and `polygon`.
- One clip kind per list: `inset` (with or without `round`), `circle`, `ellipse` or
  `polygon`. The cleaner keeps the first kind it reads and drops the others' fields; a polygon
  with another point count than the first is dropped; numbers are clamped to their ranges, as
  every keyframe value. The validator reports each of these as an error instead.
- `circle`, `ellipse`, `polygon` and `round` hold their nearest keyframe before the first and
  after the last keyframe that names them (no rest value); `inset` keeps its rest (0 0 0 0).
- A keyframes step that clips replaces the element's `clipShape` (CSS: the animation's
  `clip-path` wins). As the step holds its first keyframe before it plays and its last after,
  an element whose mask animates needs no `clipShape`.
- Every clip writer takes the new fields alike: `frameCss`, the player, the sampler's
  `combine` (one clip property: a later clip replaces every earlier kind) and the compositor.
- `KF_MAX_LENGTH` becomes 131 072 characters: 64 keyframes with every field at its longest
  JSON form and a 16-point polygon take about 77 000.
- The HyperFrames writer carries `ellipse` and `round` (frameCss writes them).

### 10.4 AI ops

No new ops (the MCP schema lists ops by name; the guide gives the fields):

- `updateElement` `set` and `addElement` take `clipShape` (one shape, or null to remove it)
  and `blend` (a mode, or null for normal). A group takes `clipShape` but no `blend` (the op
  is rejected with the reason).
- `guide("design", "animation")`'s keyframes note lists the new keyframe fields and the
  one-kind rule; `guide("design", "elements")` lists the two fields with the other common
  fields.

### 10.5 Video export

- `splitLayers` makes every element with `clipShape` or `blend` a target: its own layer
  chain, as an animated element's. Its `TargetGeom` carries `clip` (the static shape in box
  px), `blend` and `outset` (10.2): `clipOf` measures a shape, static or animated, in the box
  grown by the outset, as the CSS margin box does.
- `plus-lighter` draws with canvas `lighter`; every other mode by its own name.
- `pageOps` clips each layer by every target of its chain: the target's animated clip when
  its state has one, else its static `clip`. A layer draws with the blend of the innermost
  target in its chain that has one (`DrawOp.blend`), through `globalCompositeOperation`; a
  masked layer blends when its finished picture goes onto the frame. Layers drawn as the
  player shows them (sampled) carry the blend too.
- `ClipShape` gains an ellipse and a rounded rectangle (`rect` with `r`), drawn with
  `ctx.ellipse` and `roundRect`. `ellipse` and `round` join `NATIVE_FIELDS`.
- An `inset` clips whatever its values, `inset: [0, 0, 0, 0]` without `round` too: as CSS
  `inset(0)` in the editor and the player, it clips to the element's box, so a window group's
  photo or camera that reaches past the window stays inside it, and a still child of that
  window (a gradient scrim over the photo) keeps the window's edges instead of showing its own
  rectangle against the spilling photo (fixed 2026-11-16; templates written before the fix
  carry `round: 1` as a workaround, which still clips the same).
- Gradient fills (linear or radial, rgba stops) are not painted by the compositor: the layer
  picture is the page's own rendering of the shape, so the MP4 has the editor's angle, stop
  positions and stop alpha.
- Captures (layers.ts): the pictures at rest are taken with `clip-path` and
  `mix-blend-mode` off on the elements that carry `clipShape` or `blend` (the compositor draws
  them); the player's pictures keep the clip and drop the blend.

### 10.6 Validation and the file

- The `.glad` reader drops a malformed `clipShape` or `blend`, and a `blend` on a group,
  keeping the rest of the element.
- The template validator (template-rules/composite-rules.mjs) errors on a malformed
  `clipShape` (no shape, two shapes, a value out of range, a polygon of fewer than 3 or more
  than 16 points), an unknown `blend`, a `blend` on a group, keyframe clip fields out of range,
  two clip kinds in one list and polygons of different sizes; it warns on a blended element
  inside a group that has a `clipShape` or an animation.

### 10.7 Left for later

- Text as a mask (a text's letters as a window onto a photo or a moving scene): needs the
  text's own picture as a mask for the layers below it; the CSS side has no element-as-mask.
  Today: a picture-filled shape, or `inset`/`polygon` windows.
- Curved paths as clips (`path()` is in px in CSS and does not scale with the box); feathered
  masks beyond the `spot` field; blend modes on groups and blended elements inside clipped or
  animated groups (CSS mixes them inside the group's stacking context, the compositor with
  everything below: a group would need its own offscreen picture in the compositor, 2026-11-18);
  animated blend modes.

### 10.8 Acceptance

- `animation/clip-shape.test.ts`: `clipShape takes one shape in range and drops anything
else`, `clipShape writes CSS clip-path for each shape`, `blend takes the listed modes on
elements and none on groups`.
- `components/canvas/composite.test.ts`: `an element draws its clipShape and blend in the
page renderer`, `a clip is measured in the box grown by the element's outset`, `a glow sits
inside the element's box node, so an animated filter keeps it`.
- `animation/clip-shape.test.ts`: `the outset is the largest of half the stroke, the glow and
an outer shadow; a group has none`, `plus-lighter is a blend mode, drawn as canvas lighter`.
- `export/video/composite.test.ts`: `a clip on an element with an outset covers its stroke and
glow at inset 0`, `a plus-lighter element draws with canvas lighter`.
- `packages/cli/tests/render-look.test.ts` (skipped without Chrome): `render draws a rotated
rect's glow outside its box, at rest and under an inset clip`, `render adds overlapping
plus-lighter red and green to yellow`.
- `e2e/web/video-look.spec.ts` (render harness): `the video export draws a glow under an inset
clip and adds plus-lighter red and green to yellow`.
- `animation/effects/keyframes.test.ts`: `the keyframes effect samples circle, ellipse,
polygon and round`, `a clip shape holds its nearest keyframe at the ends`, `keyframes keep
one clip kind and one polygon size`, `64 maximal keyframes fit the kf limit`.
- `animation/composite-css.test.ts`: `frameCss and the player write ellipse and a rounded
inset alike`, `a later clip of another kind replaces an earlier one`.
- `export/video/composite.test.ts`: `a group's clipShape clips its moving children in place`,
  `a keyframes clip replaces the static clip`, `a blended element is its own layer and draws
with its blend`, `the compositor draws ellipse and rounded rect clips`, `an all-zero inset
clips to the box as CSS inset(0) does`, `a window group's inset(0) keeps its moving photo and
its still scrim inside the window`.
- `export/gladoffice-file.test.ts`: `clipShape and blend survive save and reopen; malformed
ones are dropped`.
- `agent/composite-ops.test.ts`: `updateElement sets clipShape and blend, null removes them,
a group takes no blend`.
- `packages/templates/src/motion-validate.test.ts`: `the validator checks clipShape, blend and
keyframe clip shapes`.
