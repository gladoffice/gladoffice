<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: build order, batches 2 to 4 and the showcase

Part of [motion.md](../motion.md).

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

#### Chart focus: the hover state and data keyframes of a chart (2026-11-21)

The pointer tour of a data film (a cursor points at columns, then into one series, and the
line turns into that series' own curve) as one emphasis on the chart, `chart-focus`
(`effects/chart-focus.ts`), so nothing is faked with overlay shapes or a second chart. It
plays on the chart parts above (`partTimes`: the rest and every category for the whole run,
delay 0) and on parts of them that the chart SVG tags:

- **Series.** Every mark is tagged with its series, `data-motion-part="series-k"` (bars,
  points, lines, areas). The SVG does not know the series of a mark, so `chartToSvg` lays
  the chart out a second time with each series in a colour of its own and reads each mark's
  series from its colour (only for two or more series; pies and doughnuts are not tagged).
- **Band.** One rect, `data-motion-part="band"`, the slot of category 0 over the plot's
  height, drawn before the bars with opacity 0 (at rest it is not seen, in no export) and
  `fill-opacity` 0.075 in the chart's text colour, `transform-box: fill-box`. Columns,
  lines and areas: a column slot (the bars' extent split by the categories, or the step
  between points); bars: a row, category 0 at the bottom. Pies, doughnuts, radar and
  scatter charts have none.
- **Line in data space.** A line series (line charts and a combo's lines) with a value at
  every category is drawn as a path in its data space (x the category index, y the value)
  inside a group whose `transform` maps it onto the plot, with a non-scaling stroke, and
  as a closed there-and-back outline (`M` the points, back to the first, `Z`), so the
  player's `pts` (`d: path(…Z)`) can move its points. The map is fitted from the line's own
  points; when they do not fit a line in both axes it stays a polyline (no data moves).

**Stops.** `params.stops` is the tour: up to 64 stops `ms:target`, separated by spaces or
commas, times from the run's start, ascending. A target is `-` (nothing pointed), a
category index `c` (0-based), or `c/s` (category `c` with series `s` engaged); `~k` after
either makes the line show series `k`'s values from then on. Each stop is the whole state
from its time: a stop without `/s` releases the series, one without `~k` brings the line
back to its own values. Without stops (the Animate panel) the focus points at each
category in turn, each for a share `run / (n + 1)` of the run, then lets go. Stops after
the run are dropped; whatever is still on lets go over the run's last 250 ms (or
`blend`, whichever is longer), so the chart ends at rest.

**What moves** (a pure function of the stops and the time; keyframes sampled at 120 a
second and thinned where a straight segment stays within 0.002 of every sample, 0.2 % of
a slot for the band's move, with a keyframe at least every second):

- The **focus** is a fractional category: it holds on a stop's category and glides to the
  next over `glide` ms (450; shorter when the stops are closer), ending at the stop's time,
  eased in and out (cubic). After `-` the next category is pointed at once.
- **Presence** fades in over 150 ms from the first category stop and out over 200 ms from a
  `-` stop.
- **Categories:** a category's lit share is `max(0, 1 − |i − focus|)`; its group's opacity
  is `1 − presence·(1 − series)·(1 − dim)·(1 − lit)` with `dim` 0.3: the pointed category
  full, the others at 30 %, the two either side of a gliding focus in between. `series` is
  how far a series is engaged (below): an engaged series lights its whole series instead.
- **Series:** engaging, releasing and switching a series take 150 ms (eased in and out).
  The marks of a series that is not engaged go to `seriesDim` (0.17) of their own, inside
  the pointed category to 0.5 (`max(0.5, seriesDim)`), scaled by how lit that category is;
  the engaged series stays full. The lines of the rest are dimmed as outside any category.
- **Band:** its opacity is the presence, its move the focus: `xp = 100·focus` (bars:
  `yp = −100·focus`), one shape sliding between the slots, never one per column.
- **Line:** `params.line` names the line that moves (−1: the first series drawn as a line);
  from a `~k` stop its points blend from what they show to series `k`'s values over `blend`
  ms (300, eased in and out), as `pts` on its `series-L` part (the there-and-back outline in
  data space, so series `k`'s values on the moving line's own axis). Its points fade out
  while it shows other values and back with its own. The moving line is never dimmed. Only
  when the line and series `k` have a value at every category; else the stop's `~k` is
  dropped.

**Renderers.** The sampler and the player read the same compiled steps: category opacity on
`id#i`, the series on `id#i@series-k` and `id#n@series-k`, the band on `id#n@band`.
The video export draws the categories' opacity itself; the band, the series and the line
are parts it shows as the player does, frame by frame (`sampledStep`). HyperFrames writes
the categories, the band and the series' opacity as CSS keyframes on
`[data-para-index] [data-motion-part]` (`chartPartSelector`, `chart-parts.ts`); the line's
points (`pts`) are not carried: that chart is listed in the notice and its line stays as
drawn. WebKit does not animate `d`: there the line stays as drawn too. Under reduced motion
it does not play; PowerPoint export leaves it out (the chart as drawn).

**Agent.** `addAnimation` and `setAnimation` take `chart-grow` and `chart-focus` on charts
(others are refused); `params.stops` is checked (a stop that does not parse is an error,
naming the first one); `guide animation` describes it with an example.

Acceptance (`animation/chart-focus.test.ts`, pptx-artboard `chart.test.ts`,
`export/video/chart-focus.test.ts`, `export/hyperframes/chart-focus.test.ts`,
`agent/chart-ops.test.ts`): `chart-focus dims the other categories to 30 % and lights
the pointed one`, `chart-focus glides the focus between stops and the band slides with
it`, `chart-focus engages a series: the others drop to 17 %, 50 % inside the pointed
category`, `chart-focus blends the line to another series' values`, `chart-focus lets go
by the end of its run`, `chart-focus without stops points at each category in turn`,
`chart-focus is the same for the same chart and stops`, `the player plays chart-focus on
the chart's parts as the sampler says`, `the chart SVG tags each mark with its series`,
`the chart SVG draws one hidden band for the focus`, `the chart SVG draws a full line
series in its data space`, `the video export draws chart-focus's dimming itself and its
band, series and line as the player shows them`, `HyperFrames carries chart-focus's
dimming, band and series as CSS keyframes`, `the animation ops take chart effects on
charts and check chart-focus stops`.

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

**The runtime module** (`animation/scroll-dom.ts`, `artboardScroll`): self-contained like the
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
- **Frame field `wh`:** factors `[width, height]` along the element's own sides, drawn after its own
  rotation and before `skew`: PowerPoint's presets (pptx-mapping.md, Animation presets).
- **Frame fields `fs`, `fw` and `ul`:** a text segment's size as a factor, its weight (1 bold, −1
  regular, 0 its own) and its underline (1), of segments that stay inline (`SegmentPlan.i`): PowerPoint's
  presets again (pptx-mapping.md, Text styles).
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
| `preset`    | `aurora` | one of the eleven presets below (an unknown name plays `aurora`; the validator reports it)                        |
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
| `grid-floor`    | ground `#150524`, lines `#ff4fc3`, horizon glow `#5a2a9c`                 | a perspective floor grid under a glowing horizon, a line passing every two seconds (9.38)                                        |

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
WebGL is missing the gradient alone shows: never a blank shape. The outline is stroked over
the still frame, also when it draws by pieces (several, or one dashed: build-foundation.md,
Dashed strokes), so the frame never covers the inner half of the stroke.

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

#### `axis-wave`

Built 2026-12-31. A loop on a text box: a crest passes through the letters in reading order,
one pass a period (default 3000 ms). At the crest a letter's weight, width and axes are
`axes` (default `"wght 900"`), falling off as a squared cosine over a quarter of the text on
either side. The crest starts before the first letter and ends after the last, so every period,
and a loop that stops after a number of them, starts and ends at the text as designed.
It goes by the letters' order, not their place, so it runs from the right in Arabic and
Hebrew and line after line in a paragraph. It plays in the lens's runtime piece (`crest`), with
its limit of 160 graphemes, its reflow and its rules: a pure function of time; reduced: none;
PPTX: left out, listed; static: the text as designed; exported to video from the player's
frames. Text boxes and the `loop` trigger only. Auto-animate does not pick it.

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
and checking `axis-morph`'s `from` against the family's hosted axes.

Acceptance (`animation/batch4.test.ts`, pptx-artboard `motion.test.ts`, templates
`motion-validate.test.ts`): `every shader preset is periodic in the phase and moves only
the noise domain by seed`, `a shader plan takes its colours from the palette and falls
back to the preset's`, `an unknown preset plays aurora`, `the shader loop reports its
phase and starts at the still`, `every preset's fragment source declares what it uses and
fits 2 KB`, `without WebGL the shader mounts nothing and the shape keeps its designed
gradient`, `the shader runtime draws on the step's clock and pauses with it`, `static
exports get the still frame as a picture fill, else the designed gradient`, `the exported
page carries the shader runtime only when a page uses it`, `the player mounts a loop's
shader and its drifting lens as pieces`, `turntable swings in
perspective, starts and ends each period at rest`, `the glint is hidden at rest and
brightest at the swing's ends`, `axis-morph moves the axes from from to the text's own
while fading in`, `axis-morph as a loop breathes and rests at the text's own`, `axis-wave passes a crest
through the letters in turn and rests between`, `axis-wave swells the letters at its crest only,
and takes the spans away`, `axis-lens
swells the letters near the lens by a Gaussian of their distance`, `the drifting lens is a
pure function of time and seed`, `reduced: the batch-4 loops and the lens do not play;
axis-morph fades`, `batch 4 effects export to PowerPoint as listed`, `shader-bg is a loop
on shapes with a known preset; axis effects are on text` (validator), `the runtime fits
the 14 KB budget; the shader and the lens have their own`. In the browser
(`e2e/web/motion-b1b.spec.ts`): `a shader background plays live in present mode`.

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
