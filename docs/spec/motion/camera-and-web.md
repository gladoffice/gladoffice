<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: camera, continuity, website and app motion

Part of [motion.md](../motion.md).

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
- **First-view entrances end within 1.5 s; each lasts at least 300 ms** (owner,
  2026-11-27). On a website template's page, the entrances of the elements that start in
  the first view of a 1440 × 900 window all end within 1500 ms of the page being shown
  (the time is what the plan above plays: the section's start, the element's place in it,
  the step's delay and its duration; `scripts/first-view-gate.mjs`). Loops, hovers and
  emphasis are not entrances and are not counted. An entrance in the first view is never
  shorter than 300 ms. The template validator fails a website template that breaks either
  limit. Entrances below the first view are not limited. To bring a template into the rule
  run `node tools/first-view-fit.mjs <id>` (the delays shrink first, only an entrance that
  is too long by itself shortens, never below 300 ms; order, easing and the effect stay).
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
toggle`, `a website template whose first-view entrances end after 1.5 s fails the
validator`, `a first-view entrance shorter than 300 ms fails the validator`, `the fit
brings a slow first view within 1.5 s and leaves the rest as it was`.
