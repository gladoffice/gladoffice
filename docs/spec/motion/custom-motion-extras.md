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
  `frameCss writes sx and sy as the player does`, `the guides name the extras`.
- `animation/motion.test.ts`: `spring, back and elastic easings are accepted and shaped`.
- `animation/player.test.ts`: `an additive step is made after the others of its group`.
- `packages/templates/src/motion-validate.test.ts`: `the validator checks the Custom motion
extras`.
