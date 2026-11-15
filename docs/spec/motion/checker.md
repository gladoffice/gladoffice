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
- **Camera layers.** A group, picture or clip whose box covers the frame (over 85 % of its
  area, reaching every edge) and that its own steps move, scale, turn or blur; the elements
  the page camera (`Page.camera`) moves, those covering the frame, else the largest. A
  camera move is a run of frames in which a layer moves (its slow, eased ends included),
  with its scale change, travel, turn, blur change, top speed and how many times its
  speed rises and falls (on a curve smoothed over 0.1 s each side, 15 % of its top as
  hysteresis). Its kind: **rack** (blur changes by 3 px), **whip** (1.5 frame widths a
  second, at most 600 ms), **dive** (scales by 1.5), **push** / **pull** (scales by 2 %),
  **lateral** (travels 3 % of the width), **roll** (turns 3°); a scene without one is a
  **hold**. Moves of different layers overlapping by 80 % are one move.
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

| Check        | Fails when                                                                                                                                                                                                                                                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `still`      | Nothing changes on screen for more than **1.5 s** (warn over **1.0 s**). The end hold (from the last scene's last arrival) is left out, and so is a stretch inside a marked breath of at most 3 s: a line `breath <from>-<to>` (ms on the scene's clock) in the scene's notes.                                                                         |
| `end-hold`   | The last scene holds less than **2.0 s** after its last arrival.                                                                                                                                                                                                                                                                                     |
| `crossfade`  | A scene enters with `fade` or `dissolve` (or `morph`, which the video export plays as a fade). `random` warns.                                                                                                                                                                                                                                       |
| `slow-push`  | A scene's camera makes exactly one move, a push, pull or lateral glide over at least **75 %** of the scene, scaling by at most **1.25×** and travelling at most **15 %** of the width, with one rise and fall of speed and, as written, no keyframe segment twice as fast as its neighbour or the other way; and nothing else acts in the shot: no clip plays, no motion path, no step (not a loop, an exit, or a move within the scene's first or last 800 ms that starts or ends with it) of an element holding no text travels **5 %** of the frame's diagonal or scales by **10 %**. |

## Warnings

| Check              | Warns when                                                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read-time`        | A text's longest readable run (at least 90 % of its top opacity, sharp, on screen) is shorter than **0.5 s + 0.3 s a word** (a one-word line 0.4 s; a CJK character half a word).                   |
| `shot-length`      | A scene lasts over **6 s** or under **0.4 s**.                                                                                                                                                       |
| `movers`           | For 150 ms, more than **a third** of the units on screen move at once, with at least 4 on screen and 3 moving.                                                                                       |
| `transition-kinds` | Fewer than **3** kinds of seam (or than the seams there are), or more than **5**.                                                                                                                    |
| `hard-cuts`        | Over **a third** of the seams are plain cuts.                                                                                                                                                       |
| `camera-kinds`     | Fewer than **4** kinds of camera move in the film, hold and a `whip-pan` seam included (or than the scenes there are).                                                                              |
| `camera-repeat`    | The same camera move (not hold) on **3** shots in a row.                                                                                                                                             |
| `entrance-variety` | More than **60 %** of at least 4 text entrances use one effect (keyframes count by the properties they move).                                                                                       |
| `easing-monotony`  | More than **70 %** of at least 6 steps share one easing and duration.                                                                                                                                |
| `exit-length`      | An element's exit is not shorter than its entrance.                                                                                                                                                  |
| `overshoot`        | A step on text, or one moving only opacity, eases past its end (overshoot, springs), or text keyframes pass their rest and come back. The engine has no colour tween, so colour is not checked.      |
| `text-led`         | Over **30 %** of the shots (the last, the end card, left out) have nothing but text moving below the camera.                                                                                        |
| `off-beat`         | With a beat grid (a Music clip's tempo, or the library piece's): a cut more than **one frame (33 ms)** from a beat (a transition may sit on the beat at its start, middle or end), and the hits (steps with a sound, sound-effect clips) that are. |
| `text-loop`        | A loop (float, pulse, breathe…) plays on text or a group holding text.                                                                                                                              |
| `cutout-plate`     | A cut-out (a picture named `…-cut…` or `cutout…`) over its own plate (another picture with the same box and crop at rest) slides more than **4 px** against it: the subject shows twice.               |
| `magnification`    | A photo is shown over **1.15×** its fitted size (the frame's cover for a full-frame picture, else its own box at rest), or, when its source size is known, over **1.5** screen px per source px. Cut-outs are left out: a dive goes into a cut-out or a shape. |
| `heavy-fast`       | A picture or clip whose box covers **15 %** of the frame moves faster than **1 frame width a second** without motion blur (its blur at least 2 px, or a `whip-pan` playing).                         |

The pixel pass on an exported MP4 (STUDY 7.5) is not part of this checker: it needs a
render, and the document measures above separate films from slideshows where pixels do not.

## Wiring

- **`design check`** (CLI) and MCP **`design_check`**, for a video document: each finding
  as an issue `motion-<check>`, its path the scene (`page n`), its message with the time
  and its `ids`. A fail is a **warning** and a warning **info**: for a user's video the
  checker advises (the user may want a crossfade); the template gate is where it blocks.
  `detail.motion` carries the measures. The tempo of a library piece comes from the music
  library's catalogue when the library is there (`musicLibraryDir`); a picture's source
  size from its bytes (the critic's `pictureHeaderSize`).
- **In-app `design_check`** (`agent/design-check.ts`), for a video document: the findings
  as `motion` in its output (loaded on use, only for a video), the tempo through
  `loadPieceTempos`.
- **`slides_audit`** takes `.pptx` decks only (a PowerPoint has no scenes, element times or
  camera), so it is not wired; videos are `.glad` and go through `design_check`.
- **The template validator** (`packages/templates/scripts/validate.mjs`, through
  `scripts/motion-gate.mjs`), for templates of the video categories (`video`,
  `mobile-video`, `social-story`):
  - a **fail blocks**; warnings are printed for each template checked;
  - **baseline** (owner-delegated decision, 2026-11-15): when the gate was added, 345 of
    the 768 video templates on `next` failed (still 281, slow-push 122, crossfade 67,
    end-hold 10). They are listed in `packages/templates/scripts/motion-baseline.json`
    with a hash of their motion (pages, audio, size) and the fails they had. A listed
    template whose motion is unchanged is not checked; a changed one may keep the fails it
    is listed with, and any other fail blocks; a template not listed (every new one) must
    pass. `node scripts/motion-gate.mjs --rebaseline` rewrites the hashes and fail lists of
    templates already listed and drops those that now pass; it never adds a template.
  - the music's tempo from the music library's catalogue, a template picture
    (`asset:…`) taken as the library's 1,536 px on its long side.

## Calibration

The checker's verdicts on the trial and test films (2026-11-15), still = the longest still
stretch outside the end hold, end = the end hold, both in s:

TABLE

Reading: the two trial films (one carrier, every cut caused) pass every fail; the blind-test
travel films that the owner called slideshows fail the uniform slow push; every pilot fails
(crossfades, slow pushes, long stills), as the study expected before their rebuild.

## Acceptance

`packages/artboard/src/video/motion-check.test.ts`: `a still stretch over 1.5 s fails and one
over 1 s warns`, `the end hold and a marked breath are not still stretches`, `an end hold under
2 s after the last arrival fails`, `a fade or dissolve between scenes fails as a crossfade`,
`a whole-scene uniform slow push as the only move fails`, `a push that changes speed, or a
subject acting in the shot, is not a uniform slow push`, `a text read too briefly warns`,
`a scene over 6 s warns`, `many elements moving at once warn`, `one kind of transition and
mostly plain cuts warn`, `few camera kinds and the same move three shots in a row warn`,
`the same entrance on most texts warns`, `one easing and duration on most steps warns`, `an
exit not shorter than its entrance warns`, `overshoot on text warns`, `text-led shots over
30 % warn`, `cuts off the music's beat warn`, `a loop on text warns`, `a cut-out sliding
against its own plate warns`, `a photo zoomed past 1.15x its fitted size warns`, `a large
picture moving fast without blur warns, and with blur does not`.
`packages/templates/src/motion-gate.test.ts`: `a new video template with a fail is blocked`,
`a baselined template unchanged is not checked`, `a changed baselined template may keep its
listed fails but not add one`, `a real video template is measured as its baseline says`.
`packages/cli/tests/design-video.test.ts`: `design check reports a video's motion findings
with scene, time and ids`. `packages/artboard/src/agent/validate.test.ts`… (in-app):
`design_check lists a video's motion findings`.
