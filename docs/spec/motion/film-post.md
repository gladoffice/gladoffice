<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: film post (motion blur, one grade and grain)

Part of [motion.md](../motion.md).

## 11. Film post (2026-11-15)

Motion craft round 2 (the study behind it: items 3 and 4 of "What the engine could not do"
and 7.4 #4 and #5). Two realism rules the owner set after the Golden Coast trial: **fast
moves need blur**, and **one grain and grade for the whole film**, so that photos and crisp
vectors sit in one world. Both are document-level settings of a video; the engine applies
them in the MP4 and WebM export, and the grade and grain in the preview too.

### 11.1 The document

`ArtboardDocument.film?: FilmSettings` (`packages/artboard/src/types.ts`), read only by video
documents (`kind: 'video'`; other kinds keep it and ignore it, as they do `time`). Every
field is optional; absent means the default. The reader (`video/film.ts`, `filmOf(doc)`)
clamps every number to its range and ignores a field of the wrong type, so a malformed file
never breaks an export.

| Field         | Range           | Default | What it does                                                                     |
| ------------- | --------------- | ------- | -------------------------------------------------------------------------------- |
| `motionBlur`  | boolean         | `true`  | motion blur in the MP4 and WebM export (11.2); `false` turns it off              |
| `shutter`     | 1–360 (degrees) | 180     | how long the shutter is open, as a share of a frame (180: half a frame)          |
| `samples`     | 2–16 (integer)  | 8       | the most sub-frame pictures a moving layer is averaged from                      |
| `brightness`  | 0.5–1.5         | 1       | the grade: CSS `brightness()` over the whole frame                               |
| `contrast`    | 0.5–1.5         | 1       | the grade: CSS `contrast()`                                                      |
| `saturation`  | 0–2             | 1       | the grade: CSS `saturate()`                                                      |
| `temperature` | −1–1            | 0       | warm (+) or cool (−) light: channel gains multiplied over the frame (11.3)        |
| `vignette`    | 0–1             | 0       | darker corners: black at `vignette × 0.7` in the far corners, none inside 45 %   |
| `grain`       | 0–1             | 0       | film grain over every frame, a new pattern each frame (11.3)                     |

**Default: motion blur is on for every video** (absent `motionBlur`), new or old: the rule
is that fast moves need blur, still and slow layers cost nothing (11.2), and an author who
wants a crisp strobe turns it off for the film or for one element. The look (grade,
vignette, grain) is off by default: it is a design choice, made per film.

`ElementBase.motionBlur?: false` opts one element (a group: all of it) out of the blur: its
layer is drawn once at the frame's moment whatever its speed (text that must stay sharp, a
ticker, a UI screen). Any other value means blurred.

### 11.2 Motion blur in the export

Owner rule: blur by on-screen speed, only for moving layers.

- **Shutter.** A frame at `t` (ms) opens the shutter at `t − s/2` and closes it at
  `t + s/2`, where `s = shutter / 360 × 1000 / fps` (a centred shutter, so a layer's average
  position is where the frame's moment puts it, and the first and last frames do not drift).
  Times are clamped to the video.
- **Which layers** (2026-11-15, export speed). The frame's scene is sampled again at the
  shutter's open and close only (`frameScene`, the same sampler numbers): twice a frame,
  however many copies are drawn. Each op's **move** is its matrix at an end times the
  inverse of its matrix at the frame (page px → page px). Consecutive ops whose moves agree
  within 1 output px over their pictures' corners at both ends form a **run**: a camera
  group and everything in it that does not move against it is one run, a single layer
  with a move of its own is a run of one. A run's **travel** is the farthest any corner of
  its pictures moves from the open to the close, in output px. Under 2 px the run is drawn
  as without blur. A layer drawn as the player shows it (`sampled`), a blended layer
  (`blend`) and an opted-out element's layer never join a run and are never blurred; an
  op not drawn at an end (an entrance starting, a page across a cut) stays where the frame
  has it at that end.
- **How many samples.** `n = min(samples, ceil(travel / 2) + 1)`, at least 2: about one
  sample every 2 output px, capped. The samples sit in the middle of `n` equal slices of
  the shutter; the move is straight from the open to the frame's moment and on to the
  close (two straight pieces, which follows an ease or a curve within a frame closely). A
  run whose move turns or scales (a zoom, a spin) has its copies resampled: it takes at most
  as many as fit `COPY_BUDGET` (four 1080p frames of pixels) over its box on the frame, at
  least 2; the smear below covers the wider gaps. A move that only slides keeps every
  sample: its copies are drawn at whole pixels (rounded; samples lie 2 px apart or more),
  which costs next to nothing.
- **Averaging.** The run is drawn once, as the frame has it (its ops' opacity, clips,
  filters, masks and pieces), on a frame-sized scratch canvas (`run`); that picture is
  copied `n` times onto a second one (`blur`), each copy moved by its sample's move, with
  `lighter` at `1/n` opacity (the average of premultiplied colours), and the average is
  drawn on the frame as one picture. Only the box the copies cover (with room for the
  smear, inside the frame) is cleared, copied and composited. When the slices are still
  more than 4 px apart, the average is drawn through a `blur()` of half a slice, so the
  copies merge instead of strobing. Within one frame the run's opacity, clips and filters
  are the frame's (a fade within 17 ms does not show).
- **What is not blurred.** Page transitions (their own blur stays in `whip-pan`,
  `smear-in`, `crash-zoom`), what moves inside a sampled layer's picture, a playing clip's
  own content (its frame is the frame's).
- **Formats.** MP4 and WebM through WebCodecs. Not GIF, APNG or animated WebP (small files
  with few colours), not the real-time recorder fallback (it must keep up with the clock).
- **Preview and `render --time`.** The preview stage and `render --time` show the frame's
  moment without blur (the player draws the DOM; averaging it is not cheap). The blurred
  frame is centred on that moment, so a still layer is identical and a moving one is the
  same picture smeared along its path.

### 11.3 One grade and grain for the whole film

Applied once per frame to the finished frame (every scene, transition and layer), before
the burned-in captions, which stay crisp and ungraded:

1. **Grade:** `brightness(b) contrast(c) saturate(s)` as one canvas filter, skipped when
   all three are 1. With a grade the frame is drawn on a canvas aside and comes onto the
   frame through the filter in one copy.
2. **Temperature** (2026-11-15, was a soft-light wash): channel gains, a white balance,
   multiplied over the frame (`multiply`, one fill): with `k = abs(temperature)`, warm
   `rgb(255, 255 × (1 − 0.15k), 255 × (1 − 0.4k))`, cool the same with red and blue
   swapped. Cheap everywhere (a multiply is a tenth of a soft-light without a GPU) and closer
   to what a warmer or cooler light does.
3. **Vignette:** an elliptical radial gradient over the frame (CSS `ellipse farthest-corner`),
   transparent to 45 %, black at `vignette × 0.7` at the corners; drawn once an export on a
   canvas of the frame's size and laid over each frame.
4. **Grain:** a 256 px monochrome noise tile (seeded, the same on every machine; values
   around mid grey) drawn as a repeating pattern with `overlay` at `grain` opacity, its
   cell `max(1, round(short side / 720))` output px, shifted each frame by an offset from
   the frame number (frame `n` of the export, `floor(ms × 30 / 1000)` in the preview), so
   the grain moves every frame and is the same in every export of the same film. The
   export makes the tile once at its cell size and draws it at whole-pixel offsets (no
   resampling).

GIF, APNG and animated WebP get the grade, temperature and vignette but no grain (grain
defeats their compression). The preview stage draws the same look with CSS: the scenes in a
wrapper with the grade as its `filter`, then the temperature (`mix-blend-mode: multiply`),
the vignette and the grain tile (as a
data URL) as `mix-blend-mode` layers over them, the captions above. `render --time` draws
the same CSS look over its frame. The HTML, HyperFrames and Remotion exports do not carry
the look (listed as left out; a later step can write the same CSS).

### 11.4 Grade keyframes

The keyframes effect (`keyframes`, docs/spec/video.md, 5) takes `brightness` (0–4, rest 1)
and `saturate` (0–4, rest 1), the sampler's `bright` and `saturate`: an element's own
animated grade (dip to dark, a golden flood, colour draining out). Every renderer already
draws both (the player and HTML export in the CSS filter, the MP4 export's layer filter,
HyperFrames' `frameCss`).

### 11.5 AI ops and the validator

- `setFilm {motionBlur?, shutter?, samples?, brightness?, contrast?, saturation?,
temperature?, grain?, vignette?, sharp?}` in the video op group (`agent/video-film.ts`,
  registered with `agent/video-ops.ts`): the fields given are set (null removes one, back
  to its default); out-of-range values are rejected with the range. `sharp` lists the
  elements kept sharp (`motionBlur: false` on exactly those; `[]` clears every opt-out).
  There was no document-settings op to extend; one op keeps the apply tools' op list
  short (they list names only; the MCP schema budget is unchanged). `design read` of a
  video shows `film` (with `sharp`) when anything is set. The guide's video notes say
  when to use it.
- The template validator (`template-rules/motion-rules.mjs`) checks `film` (known fields,
  numbers in range, `motionBlur` a boolean) and an element's `motionBlur` (only `false`),
  and the keyframes' `brightness` and `saturate` ranges.

### 11.6 Performance

- A frame without any layer travelling 2 px or more costs two extra samplings of the
  timeline (numbers only, no drawing).
- A blurred layer costs `n` draws and one frame-sized composite; the export grows only on
  frames with fast moves.
- The look is three to five full-frame canvas operations per frame; with none set it costs
  nothing. The grain tile is made once per export (256 × 256).
- A blurred layer's averaged picture goes through the smear blur only inside the box its
  samples cover, not the whole frame.
- Measured (2026-11-15, Chromium, a 1920 × 1080 OffscreenCanvas in a worker, ms a frame
  over a plain frame): with the GPU (Intel Iris Xe) the grade filter 3, the wash 1, the
  vignette 2, the grain 4 (the whole look about 10), a layer blurred from 8 samples 3 to 5;
  without a GPU (headless software drawing, the CI case) the grade 62, the wash 28, the
  vignette 26, the grain 96, a blurred layer 31 (110 with a frame-wide smear, before the
  box above). A JavaScript pass over the pixels instead of canvas operations measured 50 to
  80 either way, so the look stays on canvas operations. A real export (4 s, 1080p30, the
  check films below) without a GPU: no blur and no look about 7 s, blur on 9 s, blur and
  the full look 12 to 17 s on a loaded machine. Grain also makes the file larger (the
  encoder keeps it: 3 MB against 0.1 MB for the flat 4 s check film).

### 11.7 Acceptance

Unit tests (`export/video/blur.test.ts`, `export/video/look.test.ts`, `video/film.test.ts`,
`animation/effects/keyframes.test.ts`, `agent/video-ops.test.ts`,
`packages/templates/src/motion-validate.test.ts`):

- `film settings default to blur on, 180 degrees, 8 samples and no look`
- `film settings clamp out-of-range numbers and ignore wrong types`
- `a still layer gets no motion blur samples`
- `a layer moving 2 px or more gets samples in proportion to its travel, capped`
- `an opted-out element is never blurred`
- `the shutter is centred on the frame time`
- `a blurred layer is drawn as the average of its samples`
- `the grain is the same for the same frame and changes from frame to frame`
- `no look draws nothing on the frame`
- `the grade multiplies brightness, contrast and saturation in one filter`
- `the keyframes effect samples brightness and saturate`
- `setFilm sets and resets the film settings and rejects out-of-range values`
- `the validator accepts film settings and rejects unknown or out-of-range ones`
