# Background tabs rest: measurements

Every GladOffice tab lives in one page, and a tab behind another is only hidden
(`hidden` on its panel), so the browser does not slow it down as it does a background
browser tab. This page records what each editor still did behind another tab before the
shell told editors whether they are in front, and after (docs/spec/shell.md, Tabs ›
Background tabs rest; owner decision, 2026-12-03).

## How it was measured

A production build (`bun run build:web`) served by `vite preview`; headless Chromium
through Playwright, one context per row, a 1440 × 900 window, one worker. For each editor
kind: open a typical document, wait 4 s, go Home (`#/home`), wait 2 s, then count for 10 s
in the page and in every editor frame:

- **rAF/s**: `requestAnimationFrame` callbacks run (the counter wraps the function before
  any page script);
- **timers/s**: `setTimeout` and `setInterval` callbacks run;
- **observer calls/s**: `ResizeObserver`, `IntersectionObserver` and `MutationObserver`
  callbacks;
- **long tasks**: `longtask` entries and their total length;
- **main-thread busy**: the change of CDP `Performance.getMetrics` `TaskDuration` over the
  10 s; **JS heap**: `JSHeapUsedSize` at the end.

The documents: `fixtures/generated/kitchen-sink.docx`,
`apps/sheets/fixtures/generated/compatibility-kitchen-sink.xlsx`,
`packages/pptx-engine/tests/fixtures/01_standard_business.pptx`,
`e2e/web/fixtures/pdf/sample.pdf`, `e2e/web/fixtures/glad/photo.glad` (poster), the
template `website-tamarind-hill-cacao-g30832` (animated website), a new video and a new
code file from Home's cards, `fixtures/music/morning-light.gladmusic` (idle and playing),
a 40 s tone for Audio playing, and the viewer samples under
`e2e/fixtures/conversion-matrix/` (`viewers/photo.png`, `viewers/drawing.svg`,
`viewers/tone.wav`, `matrix.epub`, `viewers/matrix.otf`, `viewers/mail.eml`, `matrix.ics`,
`matrix.ipynb`, `viewers/clip.mp4`, `viewers/cube.glb`, `matrix.dxf`), a DjVu page
(`packages/djvu/tests/fixtures/mask.djvu`), a small ZIP and an unknown binary. The 3D
editor was not measured: 3D is off in the build. The script is kept with the job's files
(`../tmp/background-tabs/measure.mjs`); the main-thread share is noisy on a loaded machine,
the counts are not.

## Results (2026-12-03)

Before → after; one value where nothing changed.

| Editor (hidden behind Home) | rAF/s     | timers/s      | observer calls/s | long tasks (ms) | main-thread busy | JS heap MB |
| --------------------------- | --------- | ------------- | ---------------- | --------------- | ---------------- | ---------- |
| Home only (baseline)        | 0         | 0.1           | 0                | 0               | 0.0 %            | 14         |
| Docs                        | 0         | 0.1           | 0                | 0               | 1.1 % → 0.0 %    | 24 → 32    |
| Sheets                      | 300.5 → 0 | 116.3 → 116.4 | 120.2 → 0        | 0               | 12.6 % → 3.4 %   | 56 → 42    |
| Slides                      | 0         | 0.1           | 0                | 0               | 0.8 % → 0.7 %    | 23         |
| PDF                         | 0         | 0             | 0                | 0               | 0.0 %            | 26         |
| Design (poster)             | 0         | 0 → 0.1       | 0                | 0               | 1.3 % → 1.6 %    | 29         |
| Design (animated website)   | 0         | 0.1 → 0       | 0                | 0               | 3.2 % → 0.0 %    | 38         |
| Design (video)              | 0         | 0             | 0                | 0               | 0.0 %            | 57         |
| Code                        | 0         | 0.1 → 0       | 0                | 0               | 0.0 %            | 21 → 20    |
| Music                       | 0         | 0             | 0                | 0               | 0.0 %            | 32         |
| Music, playing              | 60.1 → 0  | 4.1 → 0       | 0                | 0               | 3.7 % → 0.0 %    | 31         |
| Image                       | 0         | 0             | 0                | 0               | 0.0 %            | 23         |
| SVG Vector                  | 0         | 0             | 0                | 0               | 0.0 %            | 23         |
| Audio                       | 0         | 0             | 0                | 0               | 0.0 %            | 20 → 16    |
| Audio, playing              | 60.1 → 0  | 0             | 0                | 0               | 3.8 % → 0.0 %    | 20 → 17    |
| E-book                      | 0         | 3.3 → 0       | 0                | 0               | 0.1 % → 0.0 %    | 20         |
| Archive                     | 0         | 0             | 0                | 0               | 0.0 %            | 18 → 17    |
| Font                        | 0         | 0             | 0                | 0               | 0.0 %            | 17         |
| Email                       | 0         | 0             | 0                | 0               | 0.0 %            | 16         |
| Calendar                    | 0         | 0.3 → 0       | 0.1 → 0          | 4 (1147) → 0    | 2.8 % → 0.0 %    | 17 → 19    |
| Notebook                    | 0         | 0             | 0                | 0               | 0.0 %            | 20 → 17    |
| Video                       | 0         | 0             | 0                | 0               | 0.0 % → 0.1 %    | 17 → 19    |
| 3D model                    | 0         | 0             | 0                | 0               | 0.0 %            | 18         |
| Paged (DjVu)                | 0         | 0             | 0                | 0               | 0.0 %            | 16 → 18    |
| CAD                         | 0         | 0             | 0                | 0               | 0.0 %            | 16 → 17    |
| Hex                         | 0         | 0             | 0                | 0               | 0.0 %            | 16 → 21    |

Heap differences are garbage-collection timing, not leaks. Calendar's long tasks before
were Home's template shelf loading on the return to Home, not the calendar (seen with the
stack probe); they did not come back.

## Which editors kept working when hidden, and what changed

- **Sheets** was by far the busiest: Univer's engines draw in a frame loop that never
  stops (about 180 frames/s across its engines, also in front while idle), and the menu fit
  (`apps/sheets/src/renderer/univer-menu-fit.ts`) moved Univer's parked popup by 8 px in a
  frame with no layout, Univer moved it back, and so on every frame (two `MutationObserver`
  callbacks and the context-submenu fix's frames with it). Now the engines' frame tasks
  leave the loop behind and return in front (`apps/sheets/src/renderer/rest-behind.ts`),
  and a popup with no layout is not fitted. The remaining 116 timers/s are Univer's own
  `bufferTime(16 | 33 | 100)` streams, which tick in front and behind alike; they are
  third-party code and stay. Tests: `sheets stops every engine's frame loop behind and runs
the same loops in front`, `a workbook opened behind starts resting`, `sheets never
restarts the loop of a render unit disposed while behind`, `sheets rests a workbook's grid
made behind, as Univer reports it (created$)` (`apps/sheets/tests/rest-behind.test.ts`), `a Univer popup with no layout (its tab behind
another) is left alone` (`apps/sheets/tests/univer-menu-fit.test.ts`).
- **Music, playing**: the score cursor's frame loop and the transport clock. Behind, both
  stop and the score draws no systems; the song and the tab's playing report go on. Test:
  `music rests behind: the score cursor stops while the song keeps sounding`
  (`apps/music/tests/mount.test.ts`). Record melody's dialog is a manual popover, so a
  press on Home or another tab no longer light-dismisses it and drops the take: `Record
melody keeps recording when its tab goes behind` (`apps/music/tests/hum-record.test.ts`).
  The chord editor is one too (`closeInEditor` in `apps/music/src/overlay.ts`): `a chord
being typed stays when the tab goes behind` (`apps/music/tests/editor.test.ts`).
- **Audio, playing**: the playhead's frame loop. Behind, it stops (and, while recording,
  the level meter and the clock), the sound and the recording go on; a sound that ends
  behind leaves the playhead where it stopped. Tests: `audio rests behind: the playhead
stops while the sound plays on`, `audio that ends behind shows the playhead where it
stopped` (`apps/audio/tests/front.test.ts`), `a recording goes on behind another tab and
is kept as a track on return` (`apps/audio/tests/editor.test.ts`).
- **Video, playing** (not measured playing): the playhead's frame loop drives the preview,
  the scene shown and the timeline's scroll, and through the scene shown the scene clips
  and effect sounds too, so freezing the playhead behind would cut sound that should play.
  It is left running behind for now (TODO.md).
- **E-book**: the page poll (selection, links and focus in the book's frames, 300 ms) runs
  only in front. Test: `the reader rests behind: its page poll stops and comes back in
front` (`packages/ebook/tests/reader-ui.test.ts`).
- Every other editor and viewer was already idle behind: the frames (Docs, Slides, PDF,
  Design) run no loop while idle, and an animated website's motion is CSS, which a hidden
  panel does not run.

Browser acceptance (`e2e/web/background-tabs.spec.ts`, Chromium): `a hidden tab's editor
runs almost no animation frames`, a workbook (idle in front too, and a changed cell is
drawn) and a playing score behind Home.

## In front: Sheets idle, Music playing (2026-12-07)

The same script, front and behind, against build 32 (A, before) and branch
`perf/front-idle` (B, after), run A B A B four times each with the same `nice`, so the
machine's load (13 to 17 on 20 threads) hit both alike; medians. Frames and timers are
counts; the main-thread share is still noisy. The Music rows were measured on the branch's
first version (d57b83b1f1), whose cursor moved on a 0.1 s timer; the final cursor runs a
frame loop, so in front it asks for about 60 frames/s with cheap callbacks, and its
main-thread share was not measured again.

| Case                       | rAF/s     | timers/s | main-thread busy | script / layout+style per 10 s |
| -------------------------- | --------- | -------- | ---------------- | ------------------------------ |
| Sheets, idle in front      | 180.4 → 4 | 115      | 17.1 % → 11.2 %  | 309 → 151 ms / 0               |
| Sheets, behind Home        | 0         | 116      | 4.3 %            | 138 → 142 ms / 0               |
| Music playing, in front    | 37 → 0    | 11 → 22  | 99.2 % → 34.0 %  | 286 → 125 ms / 402 → 351 ms    |
| Music playing, behind Home | 0         | 8        | 50.3 % → 3.6 %   | 26 → 23 ms / 354 → 53 ms       |

- **Sheets**: each Univer engine (the grid and the cell editors) asked for a frame every
  frame while it had a render task, although its only task, `scene.render()`, draws nothing
  unless a layer is dirty. Now an engine whose scenes are clean stops asking, and
  `Layer.makeDirty(true)`, where every change to a scene ends, asks again
  (`apps/sheets/src/renderer/draw-on-change.ts`). The 115 timers/s are Univer's
  `bufferTime(16 | 33 | 100)` streams (conditional formatting, data validation, drawings,
  the doc editor), which tick whatever happens; third-party, they stay. Tests: `an idle
Univer engine asks for no frames, and a change draws once`, `a change behind (no render
task) asks for no frame and draws on return` (`apps/sheets/tests/draw-on-change.test.ts`).
- **Music, playing**: a CDP trace showed little script; the main thread went to
  re-layering the page (`PaintArtifactCompositor::Update`, 2.7 s of 5 s), for two reasons.
  The tab's progress line had an `inline-size` transition restarted every 250 ms, so the
  page laid out and re-layered every frame while anything played, whichever tab was in
  front (the whole of the 50 % behind Home); it is now a `scaleX` transform the compositor
  animates. And the score cursor was placed every frame; with about 7,000 SVG nodes in the
  score every placement re-layered it, even as a transform on its own layer (hiding the
  cursor alone brought the share from 98 % to 19 %). Its frame loop now places it where
  the music is only every 0.1 s (`GLIDE` in `apps/music/src/ScoreView.svelte`), and it
  glides to each place on the compositor, at most 0.1 s behind the sound; a loop's wrap, a
  seek back or a new system jumps instead of gliding. Tests: `music rests behind: the score
cursor stops while the song keeps sounding` (`apps/music/tests/mount.test.ts`), `the
playing cursor moves on its own layer: a transform, never left`
  (`apps/music/tests/theme.test.ts`), `a playing cursor glides forward on its system and
jumps on a loop wrap, a seek back or a new system` (`apps/music/tests/cursor-glide.test.ts`),
  `the tab's progress line follows the position`
  (`apps/web/tests/components/tab-playback.test.ts`).
