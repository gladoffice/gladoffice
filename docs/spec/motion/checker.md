<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: the motion-quality checker

Owner request, 2026-11-15 (the motion craft round): videos read as "PowerPoint with good
animation" because their scenes fill, hold and get replaced. Pixel motion alone does not
separate a film from a slideshow (a slow push moves every pixel), so the checker measures
the **document**: scenes, element times, entrances, keyframes, camera layers, transitions
and the music's beat grid. Four things fail (the owner set them); the rest warns. It gates
new and changed video templates and advises everyone else through `design check`.

Status: built (2026-11-15). Thresholds below are the code's (`MOTION_LIMITS`), calibrated on
the files in [Calibration](#calibration).

## Where it lives

One pure module set in the artboard package, beside the other video helpers, with no
browser globals, so the CLI, the template validator (Node, through
`packages/templates/tools/lib/ts-imports.mjs`) and the in-app agent run the same code:

- `packages/artboard/src/video/motion-check.ts`: `motionCheck(doc, { tempo?, pictureSize?,
fps? }) → { findings, measures }`, the fails and the film-wide warnings;
- `video/motion-film.ts`: the film, sampled with the export's own timing model
  (`planVideo`, `videoAt` from `export/video/plan.ts`; `sampleTimeline` and `stepRuns`
  from `animation/sample.ts`): no second timing model;
- `video/motion-camera.ts`: camera moves, the uniform slow push, seams;
- `video/motion-steps.ts`: what the compiled steps show (entrances, easing, exits,
  overshoot, loops on text) and the beat (`video/beats.ts` `beatGrid`);
- `video/motion-frame.ts`: framing at key moments (subject size, text size, safe margin,
  labels);
- `video/motion-limits.ts`: the thresholds and the finding shape.

A finding: `{ check, level: 'fail' | 'warn', scene?, at?, time?, ids?, message, fix? }`:
the scene is the page index, `at` ms on the scene's clock, `time` on the video's, `ids` the
elements.

## The film

The document is played as the video export plays it (scene lengths exact, transitions over
the scene before, element times), at 30 frames a second. For each frame and each drawn
element: its box's four corners on screen (its own move composed through every group:
translate, scale about the centre, turn), its opacity (its own, its groups', shown or not)
and blur, and the rest of its state (masks, strokes drawn, filters, pieces, segments, a
count up's text).

- **Changing.** A frame changes when a transition plays, a video clip plays on screen, or
  an element on screen moves a corner faster than **30 px a second** (one px a frame at 30
  fps: what the eye sees frame to frame), fades faster than 0.5 a second, changes blur
  faster than 3 px a second, or changes anything else drawn. A slow creep under that is
  still: the uniform slow push is judged on its own (Fails).
- **Camera layers.** A group, picture or clip (not a cut-out, nor a group whose pictures are all cut-outs: those carry a subject) whose box covers the frame (over 85 % of its
  area, reaching every edge) and that its own steps move, scale, turn or blur; the elements
  the page camera (`Page.camera`) moves, those covering the frame, else the largest; and the
  layers of a **parallax** (2026-11-21): two or more elements at one level (top level, or
  inside one group) wider than the frame (reaching both side edges), not text, each moved
  by its own steps (usually by its own amount): each one is a camera layer, and their overlapping
  moves are one. A
  camera move is a run of frames in which a layer moves (its slow, eased ends included),
  with its scale change, travel, turn, blur change, top speed and how many times its
  speed rises and falls (on a curve smoothed over 0.1 s each side, 15 % of its top as
  hysteresis). Its kind, the first that applies: **whip** (1.5 frame widths a
  second, at most 600 ms), **dive** (scales by 1.5), **push** / **pull** (scales by 2 %),
  **lateral** (travels 3 % of the width), **roll** (turns 3°), **rack** (blur changes by
  3 px and nothing else counts: a push that also blurs is a push; before 2026-11-21 any blur
  made it a rack); a scene without one is a **hold** (`video/motion-check.test.ts`: `a
parallax camera, layers wider than the frame each moving its own amount, is a camera
move`, `a camera move that also blurs keeps its kind, and a blur alone is a rack`). Not
  checked: a layer's edge coming into the frame during a move (a parallax layer travelling
  too far); the frames show it. Moves of different layers overlapping by 80 % are one move.
- **Units.** Below the camera layers each top element is a unit (a lower third, a picture,
  a shape); a unit moves when it or anything in it moves by its own steps (without the
  page camera's).
- **Seams.** The seam into a scene is its transition's id, else: **dive** (a camera layer
  scales by 15 % in the last 300 ms), **whip** (an element covering a fifth of the frame
  crosses 1.2 frame widths a second there), **flood** (an element grows to cover 90 % of
  the frame), **match-cut** (anything changes in the last or first 100 ms), else a plain
  **cut**.
- **Arrivals.** An arrival is a step that brings something in (an entrance, or keyframes
  from transparent), ending where its keyframes come within 2 % of their last opacity and
  scale and 1 % of the frame's diagonal of their last place (a drift after that is the
  hold's action), or an element's time start.

## Fails

| Check       | Fails when                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `still`     | Nothing changes on screen for more than **1.5 s** (warn over **1.0 s**). The end hold (from the last scene's last arrival) is left out, and so is a stretch inside a marked breath of at most 3 s: a line `breath <from>-<to>` (ms on the scene's clock) in the scene's notes.                                                                                                                                                                                |
| `end-hold`  | The last scene holds less than **10 %** of the film's length after its last arrival, asked for at least **1.0 s** and at most **2.0 s** (`endHoldShare`, `endHoldFloor`, `endHoldCap`): a 6 s film holds 1 s, a 15 s one 1.5 s, a film of 20 s or more 2 s. The 2 s rule was set for films of 20-60 s, where it is 10 % or less; a 6 s explainer cannot spend a quarter of its length standing (video-gaps item 17, 2026-11-18, the rainbow rebuild).         |
| `crossfade` | A scene enters with `fade` or `dissolve` (or `morph`, which the video export plays as a fade). `random` warns.                                                                                                                                                                                                                                                                                                                                                |
| `slow-push` | A scene's camera makes exactly one move (its eased ends included): a push, pull or lateral glide over at least **75 %** of the scene, scaling by at most **1.25×** and travelling at most **15 %** of the width, whose speed rises and falls once (a peak twice the low before it, a valley half the peak) and whose keyframes, as written, have no segment twice as fast as its neighbour or going the other way; and nothing else acts in the shot (below). |

**Acting in the shot** (the slow push's "only move"): a video clip playing, a motion path,
or a step of an element that is not only text, not a loop or an exit, and not the cut's own
move (one within the scene's first or last 800 ms that starts or ends with the scene, as a
hand-made slide transition is): keyframes that travel **5 %** of the frame's diagonal, scale
by **10 %** or turn **3°**, or, for an element that is not a picture or clip, that do more
than fade (draw, fill, grow) for at least **600 ms**. Words arriving and a lower third's
plate wiping in are not the shot's action; a drawing, a chart filling or a subject crossing
the frame are.

**`text-stack`** (Remotion study, 2026-11-15, `tmp/remotion-study/REPORT.md` 4.5) is a
warning at more than **20 %** and a **fail at more than 40 %**: the share of the film's
time, the last scene (the end card) left out, in which two or more texts of different sizes
(one at least 1.2× the other on screen) stand stacked in one block: both at least 60 %
opaque and on screen, overlapping across by at least 30 % of the narrower one or aligned at
the left within twice the smaller size, one above the other with a gap of at most 1.5× the
larger size. The showcase pieces that read as motion design show it 0 % of the time, ours
58 %: a headline over a subline is a slide.

## Warnings

| Check                   | Warns when                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read-time`             | A text's longest readable run (at least 90 % of its top opacity, sharp, on screen) is shorter than **0.5 s + 0.3 s a word** (a one-word line 0.4 s; a CJK character half a word).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `shot-length`           | A scene lasts over **6 s** or under **0.4 s**. A **single-shot explainer** is not warned for being long: a scene whose notes hold the line `explainer` (one diagram, one camera, built up over its length; `guide design video-explainer`, video-gaps item 19, 2026-11-18). The camera and transition checks need two scenes or more, so a film of one shot never gets them. A **hero film** (one continuous shot or transformation, `guide design video-motion` 1; owner-approved 2026-11-21) says so with the line `hero` in any scene's notes: it gets no `shot-length`, `transition-kinds`, `hard-cuts`, `camera-kinds` or `camera-repeat` warning; every other check holds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `movers`                | For 150 ms, more than **a third** of the units on screen move at once, with at least 4 on screen and 3 moving.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `transition-kinds`      | Fewer than **3** kinds of seam (or than the seams there are), or more than **5**.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `hard-cuts`             | Over **a third** of the seams are plain cuts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `same-ground-grid-push` | A scene enters with `grid-push` from a scene with the same ground colour (the ground element's fill, else the page background): the columns read as blocks of the old page vanishing, which looks broken. Give the two scenes different grounds or pick another transition.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `camera-kinds`          | Fewer than **4** kinds of camera move in the film, hold and a `whip-pan` seam included (or than the scenes there are).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `camera-repeat`         | The same camera move (not hold) on **3** shots in a row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `entrance-variety`      | More than **60 %** of at least 4 text entrances use one effect (keyframes count by the properties they move).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `easing-monotony`       | More than **70 %** of at least 6 steps share one easing and duration.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `exit-length`           | An element's exit is not shorter than its entrance.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `overshoot`             | A step on text, or one moving only opacity, eases past its end (overshoot, springs), or text keyframes pass their rest and come back. The engine has no colour tween, so colour is not checked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `text-led`              | Over **30 %** of the shots (the last, the end card, left out) have nothing but text moving below the camera.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `off-beat`              | With a beat grid (a Music clip's tempo, or the library piece's): a cut more than **one frame (33 ms)** from a beat (a transition may sit on the beat at its start, middle or end), and the hits (steps with a sound, sound-effect clips) that are.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `text-loop`             | A loop (float, pulse, breathe…) plays on text or a group holding text.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `cutout-travel`         | A warning to look at, never a fail: photo cut-outs are allowed. A cut-out (a picture named `…-cut…` or `cutout…`) travels against the photo it stands on: against its own full-frame plate (another picture with the same box and crop at rest) by more than **4 px** (look for the subject showing twice), or across the photo behind it (the topmost picture drawn before it under its centre, not a drawing: a transplant) by more than **3 %** of the frame's diagonal. Measured in the photo's own frame, so a move of the camera, or of a group carrying both, is not travel, nor is scaling about the cut-out's own centre (breathing); frames in which it is shown over **1.15×** its own size against the photo are its wipe or a dive through it and do not count. Not checked: a cut-out over a flat colour, a graphic or an illustrated ground (collage, sticker, product), and a subject breaking out of a framed photo (its plate not covering the frame). The question it asks (owner, 2026-11-15, Golden Coast v2; AUTHORING recipe 12): does the move read as a design gesture or as a fake physical event? Fake physics (a boat sailing with no wake, bob, shadow or blur, a duplicate showing, mismatched light) needs footage or a drawn subject. |
| `magnification`         | A photo is shown over **1.15×** its fitted size (the frame's cover for a full-frame picture, else its own box at rest), or, when its source size is known, over **1.5** screen px per source px. Cut-outs are left out: a dive goes into a cut-out or a shape.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `heavy-fast`            | A picture or clip whose box covers **15 %** of the frame moves faster than **1 frame width a second** without motion blur (its blur at least 2 px, or a `whip-pan` playing).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `no-actor`              | Fewer than **60 %** of the shots have an actor: an element that is not only text (not a camera layer) whose keyframes travel **10 %** of the frame's diagonal or turn **8°**, or that follows a motion path; the cut's own moves (first or last 800 ms, starting or ending with the scene) do not count, a loop does.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `no-turn`               | Fewer than **40 %** of the shots have something turning **3°** or more: any element, text included, or the camera, by its keyframes (a loop, a page camera, a text effect's letters too).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `end-still`             | The end hold (from the last arrival) stands still for more than **1.2 s** at a stretch: the end card must stay alive (a drift of 1-2 %, a 1-3° turn, a moving field). `end-hold` (above) still applies.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `landing-only`          | **Info** (never gates): of at least 3 travel moves (keyframes moving 5 % of the diagonal), over **90 %** are ease-out landings (fastest in their first 30 %) and none crosses **30 %** of the frame (across or down) at an even speed (fastest in the middle, or level).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

### Framing at key moments

Video motion round 2 (owner-approved 2026-11-18): what the frame shows once a shot has landed,
measured on the same film (`video/motion-frame.ts`). A shot's **key moment** is its hold: the
frame halfway between its last arrival and its end; a line `key <ms>` (the scene's clock) in
the scene's notes names it instead, one or more, where the shot table puts the moment that
matters. Sizes are scaled to a 1080p frame by the frame's short side (its height for a
landscape frame; 1080 for a 1080 x 1920 vertical one, which a phone shows at the same width).
A text's ink is estimated from its characters (0.5 em, CJK 1 em, plus letter spacing), its
lines and its alignment inside its box, so a centred phrase in a wide box is not its box.
An element counts only where its clips leave it visible (video-gaps item 16, 2026-11-18): the
clips of its groups and its own, each at that frame (a keyframes clip while it plays or holds,
else the element's `clipShape`), as the box around the clip shape on screen. An element cut
away entirely is not on screen; a subject, a label's ink or the element a label covers is
measured by its visible part (a ring cut to a bow by its group's wipe is the bow).

| Check           | Warns when                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `subject-size`  | At a key moment the shot's subject (its largest unit on screen that is not text, ground, texture, a camera layer or a picture covering 85 % of the frame: the world, not a subject) is under **a third** of the frame: its box's height against the frame's height and its width against the frame's width, the larger counting (a train or a bar chart is wide, not tall). The end card and shots of text only are left out. |
| `text-size`     | A text at a key moment is drawn under its role's size at 1080p: a **title 64 px**, a **caption 36 px**, a **label** (and a stat label and every other text) **28 px**; the caption track's size too (`captions.style.size` x 1080 under 36 px).                                                                                                                                                                               |
| `safe-margin`   | A text's ink at a key moment reaches into the outer **5 %** of the frame (of its width at the sides, its height at the top and bottom). Pictures, grounds and shapes may bleed.                                                                                                                                                                                                                                               |
| `label-cover`   | A label (role `label` or `stat-label`) covers more than **a quarter** of the element it labels: the nearest element on screen that is not text, ground, texture, a camera layer or a full-frame picture. A shape holding the whole label is the label's plate (a tag, a pill, a bar), not what it labels, so a label set on its subject as a small tag passes.                                                                |
| `label-overlap` | Two labels' inks overlap at a key moment.                                                                                                                                                                                                                                                                                                                                                                                     |

All five warn, never fail: the four fails are the owner's and gate templates, and each of these
has a legitimate exception a document cannot see (a wide shot that wants a small subject, a
deliberate bleed of a giant word, a dense diagram's micro label). They are what the guide's
pixel evidence looks for on the rendered frames; the checker finds them before a render.

**Report only** (`measures`, no finding: the study found they do not separate films from
slideshows): the text-stack share, the shots with an actor and with a turn, the end hold's
longest still stretch, and the moves: how many travel, the share that land, that cross, that
curve (a motion path, or keyframe positions off a straight line by 2 % of their travel), that
turn, and that spring (an easing past its end).

The pixel pass on an exported MP4 (STUDY 7.5) is not part of this checker: it needs a
render, and the document measures above separate films from slideshows where pixels do not.

## Wiring

- **`design check`** (CLI) and MCP **`design_check`**, for a video document: each finding
  as an issue `motion_<check>` (the check id in snake_case: `motion_end_hold`), its path the scene (`page n`), its message with the time
  and its `ids`. A fail is a **warning**, a warning and a note **info**: for a user's video the
  checker advises (the user may want a crossfade); the template gate is where it blocks.
  `detail.motion` carries the measures. The MCP tool's description gains four words (the
  schema budget). The tempo of a library piece comes from the music library's catalogue
  when the library is there (`musicLibraryDir`, `tempoLookup`); a picture's source size
  from its bytes (the critic's `pictureHeaderSize`).
- **In-app `design_check`** (`agent/design-check.ts`), for a video document: the findings
  as `motion` in its output (loaded on use, only for a video), the tempo through
  `loadPieceTempos`.
- **`slides_audit`** takes `.pptx` decks only (a PowerPoint has no scenes, element times or
  camera), so it is not wired; videos are `.glad` and go through `design_check`.
- **The template validator** (`packages/templates/scripts/validate.mjs`, through
  `scripts/motion-gate.mjs`), for templates of the video categories (`video`,
  `mobile-video`, `social-story`):
  - a **fail blocks**; warnings are printed for each template checked;
  - **baseline** (owner-delegated decision, 2026-11-15): when the gate was added, 304
    of the 768 video templates on `next` failed (still 271, slow-push 80, crossfade 67, end-hold 10:
    the auto-animated stories hold still and push slowly). Every video template is listed in
    `packages/templates/scripts/motion-baseline.json` with a hash of its motion (pages,
    audio, size) and the fails it had. A listed template whose motion is unchanged is not
    checked again (a full run stays fast); a changed one may keep the fails it is listed
    with, and any other fail blocks; a template not listed (every new one) must pass.
    `node scripts/motion-gate.mjs --rebaseline` records every video template as it is now,
    but takes in no fail a template was not listed with (a new failing template stays out
    and keeps failing). `node scripts/motion-gate.mjs <ids>` checks templates on their own.
  - **A new check that fails** (`text-stack`, 2026-11-15): `--rebaseline --record
text-stack` takes that check's fails into the entries of templates whose motion is
    unchanged since they were listed (their recorded state); a changed or new template must
    pass it. Without `--record` no fail is taken in.
  - **After the retirement** of the old video templates (2026-11-16) the baseline lists the 15
    video templates that remain (the redone ones and the four stories and mobile videos kept), all
    passing with no listed fail.
  - the music's tempo from the music library's catalogue (`video/beats.ts`
    `tempoLookup`), a template picture (`asset:…`) taken as the library's 1,536 px on its
    long side at its recorded aspect (`assets/library.json`).

## Scenery stays level

Owner, 2026-11-22 (figure round): the old video generators opened many scenes with the
camera group turned about 1.5 degrees, easing to level (`video-what-one-home-throws-away-g35347`,
`cam1`), so counters and buildings looked slanted as the scene began. Owner, 2026-11-23: the
same small turns later in a scene still tilt the whole room ("the kitchen counter is still
crooked; this scene is not about an earthquake", `story-open-house-sunday-g35287`, `rm4`
turning to -2.5 degrees). Scenery is level at every moment:

- A camera is a group whose id is `cam` after nothing, one letter, or anything ending in `-`,
  `_` or a digit, then an optional number (with an optional letter after it) or a capital
  letter (`cam1`, `ecam`, `a-cam`, `p2-cam`, `s4cam`, `camE`, `cam5a`; not `webcam`, `camp`
  or `camera-1`). A scenery group is a group that is no
  library figure and holds a scene layer of the asset library (an asset id with
  `-layer-back-`, `-layer-mid-` or `-layer-front-`: a room, a street, a landscape), or is
  such a layer itself.
- Every turn in a camera's or a scenery group's keyframes must be 0. Two kinds of turn are
  deliberate and stay: a spin (any turn of 20 degrees or more in the motion) and a shake (the
  turn changing direction three times or more, as a camera shakes or a boat rocks). A kept
  spin or shake still ends level: when its last turn is not 0 and under 20 degrees, that
  last turn is 0 and the rest of the motion stays (owner, 2026-11-23: two shakes drifted
  to 3.5 and 2.8 degrees, `story-black-friday-3-days-left-g35303` `cam5` and
  `video-how-a-qr-code-stores-data-g35236` `s1-cam`).
- The template validator refuses a camera or scenery group that turns a little
  (`cameraProblems`, through `validate-core.mjs`, so the per-template test and
  `node scripts/validate.mjs` both run it); the templates whose figures are being re-cast
  (`tools/lib/figure-pending.mjs`) wait for their re-import.
- `node tools/level-cameras.mjs [--write] [ids]` sets those turns to 0 and changes nothing
  else: each matched motion's `kf` is set at its own path in the JSON text
  (`levelCamerasText`, `tools/lib/level-cameras-text.mjs`), so another element with the
  same keyframes text keeps it, a `kf` written as an array is levelled too, and only the
  motions actually rewritten are reported; the same `levelCameras`
  (`tools/lib/level-cameras.mjs`, plain JavaScript without imports) is what the video
  generators outside the repository call before they write a template.
- Acceptance: `a camera that turns a little at any moment is levelled and nothing else
moves`, `a room that turns a little is levelled`, `a spin, a shake, a level camera and a
group that is no scenery are kept`, `a shake or a spin that ends turned a little ends level,
the rest kept`, `the camera ids`, `the validator refuses a camera that
turns a little`, `the writer levels only the matched motions, by path, strings and arrays`
(`packages/templates/tools/lib/level-cameras.test.mjs`).

## Batch variety

Owner rule, 2026-11-15: no two video templates of a batch share a shot sequence or a
signature move; the recipes are a vocabulary, not a formula. `batchVariety(items, { reference?
})` (`packages/artboard/src/video/motion-variety.ts`, pure, on the same film as the checker)
compares documents with each other and with a reference (the software demo). Warnings only;
it gates nothing.

- **Shots.** A scene splits into shots at its cuts inside the scene: where an element covering
  half the frame starts or ends by its time, and where a dive or a whip of the camera ends.
- **Fingerprint.** Per shot a token of four fields: its length (**S** under 1.5 s, **M** up to
  4 s, **L** longer), its camera (the largest camera move overlapping half the shot, else
  `hold`), how it ends (the seam's kind, `dive` or `whip` for a camera move ending it, `cut`
  for a cut inside the scene, `end` for the last), and whether an actor moves in it
  (`actorSteps`, A or -). Plus its **signature move**: the largest of its camera moves and of its transitions that
  are not cuts or crossfades, each measured against its unit (a dive, push or pull of 1.5×,
  a whip of 1.5 frame widths a second, a lateral of half the width, a rack of 30 px of
  blur, a roll of 20°, a transition 1); only when none reaches half its unit, the largest
  actor move (`actor:travel` against 30 % of the diagonal, `actor:turn` against 20°,
  `actor:path`). Its **place**: the film's first, middle or last third.
- **Distance.** The edit distance of two token sequences (a token differing in k of its four
  fields costs k/4, a shot more or fewer costs 1), divided by the longer sequence.
- **Warnings.** A pair closer than **0.35** shares a shot sequence; a pair whose signature
  moves have the same kind at the same place shares a signature move. With a reference,
  each document is compared with it the same way.
- **Script.** `node packages/templates/scripts/motion-variety.mjs <ids or files…>
[--against-demo]` prints each fingerprint and the pairs, the flagged ones marked;
  `--against-demo` adds the software demo (`tmp/motion-craft-2/work/trials/demo-software.glad`,
  or `--demo <file>`) as the reference. A `.glad` file or a template `.json` both work.
- **Calibration** (2026-11-15): the round-2 trials are mutually distinct (demo, explainer
  and Golden Coast v2: distances 0.62-0.93, signatures camera:dive, camera:pull and a
  whip-pan), and so is trial A from each. Golden Coast v2 against trial C, of which it is
  a revision, shares the sequence (0.07) and the signature (whip-pan in the middle); the demo's
  template against its `.glad` 0.07. The 12 pilots (`tmp/video-pilot`, old versions) cluster:
  15 warnings; heating-bill, larch-street, riverside and teacher-tribute share a sequence (long
  pushes and holds joined by fades, 0.14-0.33), hollis-grill with salt-tongue and northstar
  (0.25-0.33), kit-repair with tern-daypack (0.25), and four open on the same signature, a
  camera push. None is close to the demo.

Acceptance (`packages/artboard/src/video/motion-variety.test.ts`): `the same shot sequence
is flagged and a different one is not`, `the same signature move at the same place is
flagged`, `a cut inside a scene splits its shots`, `a document like the reference is
flagged against it`.

## Calibration

The checker's verdicts on the trial and test films (2026-11-15), still = the longest still
stretch outside the end hold, end = the end hold, both in s; text-stack = its share of the film
before the end card; actor shots and turn shots = the shares of shots with an actor and a turn;
end still = the end hold's longest still stretch (s); moves = travel moves / landings /
crossings:

| Film                                              | Fails                                           | Warnings                                                                                                                                                                                                   | still | end  | text-stack | actor shots | turn shots | end still | travel / land / cross |
| ------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | ---------- | ----------- | ---------- | --------- | --------------------- |
| Trial A (Ferro Light)                             | none                                            | read-time 2, off-beat 1, text-stack 1, movers 2, end-still 1                                                                                                                                               | 0.50  | 3.10 | 36 %       | 80 %        | 60 %       | 3.10      | 14 / 2 / 5            |
| Trial C (Golden Coast)                            | none                                            | text-led 1, read-time 2, exit-length 1, no-turn 1, magnification 9, off-beat 1, heavy-fast 2, movers 1                                                                                                     | 0.70  | 2.08 | 0 %        | 67 %        | 0 %        | 0.03      | 12 / 1 / 2            |
| pilot mobile-video-hollis-grill-route-g3351       | slow-push 3, crossfade 2, still 1               | transition-kinds 1, camera-kinds 1, camera-repeat 1, shot-length 2, text-led 1, entrance-variety 1, no-actor 1, no-turn 1, text-stack 1, off-beat 3, magnification 3, end-still 1                          | 4.30  | 4.10 | 31 %       | 0 %         | 0 %        | 1.47      | 0 / 0 / 0             |
| pilot mobile-video-salt-tongue-storm-jacket-g7270 | text-stack 1, slow-push 2, still 1              | transition-kinds 1, camera-kinds 1, text-led 1, entrance-variety 1, no-actor 1, no-turn 1, off-beat 3, magnification 3, end-still 1                                                                        | 3.20  | 4.10 | 85 %       | 0 %         | 0 %        | 1.30      | 0 / 0 / 0             |
| pilot story-merri-flats-team-table-g5205          | crossfade 3, text-stack 1, still 2, slow-push 1 | transition-kinds 1, camera-kinds 1, text-led 1, read-time 1, no-actor 1, no-turn 1, still 2, magnification 4, off-beat 1                                                                                   | 2.83  | 2.54 | 69 %       | 0 %         | 25 %       | 0.60      | 0 / 0 / 0             |
| pilot story-northstar-cool-horizon-g9024          | slow-push 2, text-stack 1, still 1              | transition-kinds 1, camera-kinds 1, text-led 1, read-time 1, no-actor 1, no-turn 1, magnification 1, movers 1                                                                                              | 2.33  | 4.25 | 73 %       | 0 %         | 33 %       | 1.03      | 0 / 0 / 0             |
| pilot video-heating-bill-explainer-g34336         | still 8, crossfade 5, slow-push 1, text-stack 1 | transition-kinds 1, camera-kinds 1, camera-repeat 1, shot-length 6, read-time 1, no-actor 1, no-turn 1, off-beat 1, movers 2, still 4, end-still 1                                                         | 6.33  | 6.10 | 62 %       | 0 %         | 0 %        | 1.97      | 0 / 0 / 0             |
| pilot video-kit-repair-open-day-g8495             | text-stack 1, still 3, slow-push 1              | transition-kinds 1, camera-kinds 1, camera-repeat 1, shot-length 2, no-actor 1, off-beat 3, magnification 7, end-still 1                                                                                   | 3.30  | 3.70 | 52 %       | 0 %         | 80 %       | 3.43      | 0 / 0 / 0             |
| pilot video-larch-street-house-tour-g34334        | slow-push 5, text-stack 1, still 7, crossfade 6 | transition-kinds 1, camera-kinds 1, camera-repeat 1, shot-length 1, read-time 1, entrance-variety 1, no-actor 1, no-turn 1, still 1, off-beat 5, movers 2, magnification 3, end-still 1; info landing-only | 6.10  | 5.80 | 74 %       | 0 %         | 0 %        | 1.90      | 4 / 4 / 0             |
| pilot video-our-family-day-nz-g10709              | slow-push 2, still 3, text-stack 1              | transition-kinds 1, camera-kinds 1, text-led 1, no-actor 1, no-turn 1, magnification 4                                                                                                                     | 4.47  | 3.77 | 51 %       | 0 %         | 0 %        | 0.57      | 1 / 0 / 0             |
| pilot video-pan-and-pantry-channel-intro-g34331   | still 1, end-hold 1                             | transition-kinds 1, camera-kinds 1, read-time 1, no-actor 1, no-turn 1, still 1, overshoot 1, text-stack 1, off-beat 1                                                                                     | 2.33  | 1.47 | 39 %       | 0 %         | 33 %       | 0.27      | 0 / 0 / 0             |
| pilot video-riverside-night-market-recap-g34333   | slow-push 3, text-stack 1, still 8, crossfade 3 | transition-kinds 1, camera-kinds 1, shot-length 1, text-led 1, read-time 1, no-actor 1, no-turn 1, off-beat 4, magnification 4, end-still 1                                                                | 4.20  | 3.30 | 61 %       | 0 %         | 17 %       | 1.30      | 0 / 0 / 0             |
| pilot video-teacher-retirement-tribute-g34335     | slow-push 4, text-stack 1, still 5, crossfade 5 | transition-kinds 1, camera-kinds 1, shot-length 6, no-actor 1, no-turn 1, off-beat 4, still 1, end-still 1                                                                                                 | 5.90  | 4.75 | 86 %       | 0 %         | 0 %        | 2.27      | 0 / 0 / 0             |
| pilot video-tern-daypack-promo-g34332             | slow-push 4, text-stack 1, still 4              | transition-kinds 1, camera-kinds 1, camera-repeat 1, shot-length 1, no-actor 1, no-turn 1, off-beat 1, still 1, end-still 1                                                                                | 4.27  | 3.97 | 82 %       | 0 %         | 20 %       | 1.43      | 0 / 0 / 0             |
| blind astra video-ferro-light-launch-g34331       | text-stack 1, still 2                           | read-time 2, entrance-variety 1, movers 1, end-still 1                                                                                                                                                     | 2.57  | 2.46 | 85 %       | 100 %       | 100 %      | 2.43      | 8 / 3 / 1             |
| blind astra video-golden-coast-journey-g34333     | text-stack 1, slow-push 4                       | transition-kinds 1, camera-kinds 1, camera-repeat 1, text-led 1, entrance-variety 1, no-actor 1, no-turn 1, magnification 3, heavy-fast 2, movers 1, end-still 1                                           | 0.40  | 3.73 | 40 %       | 17 %        | 0 %        | 3.73      | 5 / 4 / 0             |
| blind astra video-northvale-water-report-g34332   | text-stack 1, still 1                           | transition-kinds 1, camera-kinds 1, shot-length 1, text-led 1, read-time 1, entrance-variety 1, no-actor 1, no-turn 1, movers 4, still 1, end-still 1; info landing-only                                   | 1.53  | 3.06 | 88 %       | 0 %         | 0 %        | 3.03      | 5 / 5 / 0             |
| blind opus video-ferro-light-launch-g34331        | text-stack 1                                    | read-time 3, entrance-variety 1, no-actor 1, no-turn 1, still 2, movers 1, end-still 1                                                                                                                     | 1.43  | 2.52 | 60 %       | 40 %        | 20 %       | 2.53      | 7 / 4 / 0             |
| blind opus video-golden-coast-journey-g34333      | slow-push 3, crossfade 1                        | text-led 1, read-time 2, entrance-variety 1, no-actor 1, no-turn 1, text-stack 1, magnification 4, heavy-fast 1, movers 1                                                                                  | 0.77  | 2.00 | 23 %       | 0 %         | 0 %        | 0.03      | 3 / 1 / 1             |
| blind opus video-northvale-water-report-g34332    | text-stack 1, slow-push 1, still 1              | hard-cuts 1, shot-length 2, read-time 4, entrance-variety 1, easing-monotony 1, no-actor 1, no-turn 1, movers 5, end-still 1                                                                               | 1.67  | 2.48 | 60 %       | 0 %         | 0 %        | 2.47      | 5 / 2 / 1             |

Reading: the two trial films (one carrier, every cut caused) pass every fail; the blind-test
travel films the owner called slideshows fail the uniform slow push; of the launch films the
one whose pixels stood still 2.6 s fails the still stretch (2.57 s here) and the other passes;
every pilot fails (crossfades, slow pushes, long stills), as the study expected before their
rebuild. The Remotion study's checks (2026-11-15): every pilot and five of the six blind films
stack text as slides (31-88 % of the time) and have almost no actors or turns; trial A, which
was built around an acting pan, has an actor in 80 % of its shots and a turn in 60 %, but holds
its end card still for 3.1 s; trial C keeps its end alive and stacks no text, but turns
nothing. The text-stack fail took in 201 existing templates' fails through the baseline
(`--record text-stack`), with no other verdict changed: 307 of the 768 now carry a fail. The still threshold of one px a frame reproduces the trial workers' and the pixel
pass's own numbers (trial A 0.50 s, the a-X launch film 2.57 s against 2.60 s).

## Acceptance

`packages/artboard/src/video/motion-check.test.ts`: `a still stretch over 1.5 s fails and one
over 1 s warns`, `the end hold and a marked breath are not still stretches`, `an end hold under a
tenth of the film, at least 1 s and at most 2 s, after the last arrival fails`, `a fade or dissolve between scenes fails as a crossfade`,
`a whole-scene uniform slow push as the only move fails`, `a push that changes speed, or a
subject acting in the shot, is not a uniform slow push`, `a text read too briefly warns`,
`a scene over 6 s warns, and not a declared single-shot explainer`, `a declared hero film is not warned for shot length, camera or transition variety`, `many elements moving at once warn`, `one kind of transition and
mostly plain cuts warn`, `grid-push between pages with the same ground warns`, `few camera kinds and the same move three shots in a row warn`,
`the same entrance on most texts warns`, `one easing and duration on most steps warns`, `an
exit not shorter than its entrance warns`, `overshoot on text warns`, `text-led shots over
30 % warn`, `cuts off the music's beat warn`, `a loop on text warns`, `a cut-out travelling
against its photo warns, and not with the camera, breathing, as a wipe, on a drawn ground or
breaking out of its frame`, `a photo zoomed past 1.15x its fitted size warns`, `a large
picture moving fast without blur warns, and with blur does not`, `a headline stacked over a
subline warns and over 40 % of the film fails`, `shots without an actor warn`, `shots without
a turn warn`, `an end card standing still for over 1.2 s warns`, `landings only and no
crossing is noted`.
`packages/artboard/src/video/motion-frame.test.ts`: `a small subject at the hold warns and a
large or wide one does not`, `key moments come from the scene notes`, `text under its role's
size at 1080p warns, scaled by the short side`, `small captions warn`, `text inside the 5 %
margin warns and a centred phrase in a wide box does not`, `a label covering the element it
labels warns`, `overlapping labels warn`, `framing counts only what a
group's clip leaves visible`.
`packages/templates/src/motion-gate.test.ts`: `a new video template with a fail is blocked`,
`a baselined template unchanged is not checked`, `a changed baselined template may keep its
listed fails but not add one`, `recording a new check takes in only unchanged templates' fails`, `a real video template is measured as its baseline says`.
`packages/cli/tests/design-video.test.ts`: `design check reports a video's motion findings
with scene, time and ids`. `packages/artboard/src/agent/video-ops.test.ts` (in
`write_design writes a video's scenes and design_check accepts its kind`): design_check
lists a video's motion findings. Also `a group's move carries its children on screen`.
