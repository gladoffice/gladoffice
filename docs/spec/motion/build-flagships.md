<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: build order, the hand-made flagships

Part of [motion.md](../motion.md).

### 9.16 Hand-made flagships, batch 1: photography, painting and drawing (2026-10-22)

Owner request: motion that is clearly designed, measured against the hand-made
`presentation-tidal-marsh-restoration-report-g2262`. One flagship presentation per family is
choreographed by hand, page by page: the family's material effect leads, each page has one
idea and one hero moment, the rest is quiet support; click steps where a presenter talks
through points; neighbouring pages differ in transition and rhythm.

A hand-made template has element animations and no `motion.version` (7.10, existing motion):
its `motion` keeps only `family`, so auto-animate skips it (`skip: 'hand-made'`) and never
replans it. Layout, text and pictures are untouched.

| Family             | Flagship                                               |
| ------------------ | ------------------------------------------------------ |
| photo-editorial    | `presentation-helios-built-horizon-g13288`             |
| photo-aerial       | `presentation-ledger-green-lane-g5005`                 |
| photo-studio       | `presentation-glaze-and-thread-g8711`                  |
| photo-cinematic    | `presentation-northbound-move-map-g13176`              |
| photo-film         | `presentation-maof-rooftop-zine-g13086`                |
| photo-process      | `presentation-singapore-order-handover-case-g4580`     |
| watercolour        | `presentation-jamaica-clubhouse-garden-review-g4568`   |
| gouache            | `presentation-bandung-library-fifty-years-tl001`       |
| oil-paint          | `presentation-atelier-linen-sample-register-g5380`     |
| pastel-crayon      | `presentation-little-stage-lab-g10409`                 |
| ink-wash           | `presentation-kenya-cloudline-learning-identity-g4552` |
| impressionist      | `presentation-shanghai-cloud-route-g6346`              |
| classical-painting | `presentation-ireland-weather-screenings-g8615`        |
| quiet-minimal      | `presentation-jamaica-sound-specimens-g8064`           |
| pencil             | `presentation-prairie-porch-g12231`                    |
| pen-line           | `presentation-puddle-instruments-g12412`               |
| chalk              | `presentation-scotland-trail-reading-g10032`           |
| doodle-cartoon     | `presentation-tiny-bean-first-year-tl031`              |
| technical          | `presentation-ireland-room-for-weather-g12313`         |

Two websites follow the same idea with scroll reveal, scroll pieces and hover:
`website-listening-courtyard-g6503` (photo-studio: each page's hero lit differently, fading
as it scrolls away) and `website-slant-room-g12017` (ink-wash: paintings spread from wet
points and drift against the scroll, headings written with a nib). photo-screen has no
template and expressive has no presentation, so they have no flagship.
Lessons for the engine and for auto-animate, found while making them: the turntable's
glint and `sheen` light the whole box of a cut-out, outside its alpha (use the turntable
with `glint: false`, no sheen on cut-outs); `draw-on` does not hide a dashed stroke before
it starts (dashed seams take `wipe`); `progress-fill` on a bar about as tall as it is wide
picks the wrong axis (vertical bars take `wipe` from the bottom); impressionist's `dab-in`
is not built (dry `brush-reveal` with eight strokes stands in).

Acceptance (`auto-animate-v2.test.ts`): `the hand-made flagships of the photo, painting and
drawing families are skipped`.

### 9.17 Signatures as built: the remaining material and assembly effects (2026-10-22)

The material and assembly signatures of 9.3 that the families of section 3 name and that
were not built yet, so that the flagship designers no longer have to stand in for them
(9.16: `row-build` for `stitch` and `weave`, `blinds` for warp, weft and folds, `iris` for
`pattern-grow`, `spotlight` for `backlight`, `tier-drop` for `stomp`, dry `brush-reveal`
for `dab-in`). On the engine of 9.6 with the parts, pieces, members and masks of 9.7 to
9.13. Every effect is seeded by the element's id (`ctx.seed`), fades in 200 ms under
reduced motion, ends at the element as designed (static exports draw that), plays in
present mode, the Animate panel's preview and the HTML export, and is written to
PowerPoint as its nearest preset with the loss in the export notice. Where a row of
section 2 and this section differ, this section is what is built.

**The runtime budget.** None of them adds code to the base runtime except one frame field
(`hard`, below). Most compile to keyframes the player already plays (clip polygons,
filters, 3-D turns, ghost pieces, overlays, members). Four patterns need a mask: they live
in an optional module, `material-sig.ts` (`signatureMask`, the same contract as
`materialMask`: a pure arrival map from pattern, seed, size and parameters), which an HTML
export carries only when one of its pages plays one of them, combined with the material
engine when both are used (`maskSource`). The live players and the video frame renderer
use both through `anyMask`. `pixel-resolve` steps through SVG filters the renderer draws
(MotionParts), as `carve` does, through the same frame field.

**Measured** (2026-10-22, gzip, unminified): the base runtime with every piece and the
scroll module is 14,198 bytes (14,180 before; the `hard` shadow in the player), under the
14,336 budget; the signature mask module is 1,606 bytes on its own (a test keeps it under
2 KB) and travels only with pages that play one of its patterns.

**New frame field.** `hard`: a hard offset shadow, px down and right, black (a CSS
`drop-shadow(h h 0 #000)` composed into the element's one filter, after the lift and the
plates; the video renderer draws it as a filter). At rest 0.

**Ghost pieces in video.** A ghost piece (9.8) now carries its frame's clip (`inset`,
`circle`, `polygon`) and filters in the video renderer too, as the player draws them: a
folded half is a copy of the element clipped to that half.

| Effect             | Kind             | Params (defaults)                                                              | Built as                                                                                                                                                                                                                                                                                                                                                                                                                                         | Reduced | PowerPoint (notice)    |
| ------------------ | ---------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- | ---------------------- |
| `stitch`           | entrance         | `kind` cross / running / satin, `cell` 2.5 (% of the width), `from` left, 1800 | a stepped clip polygon (15 frames a second): the element is a grid of cells stitched in serpentine rows from `from` (top or bottom: rows from that edge; left or right: the first row starts on that side); a band of cells runs ahead of the finished ones: `cross` each a `/` half (the upper-left triangle), `running` every other cell (the out pass), `satin` under a slanted front; the finished cells catch up (the `X`, the return pass) | fade    | wipe from the top      |
| `weave`            | entrance         | `warp` 24, `weft` 24, `from` left, 1600                                        | a stepped clip polygon: every other warp column hangs down from the top edge over the first 35 %, then the weft rows pass one after another, each crossing the warp cell by cell from alternate sides (the first from `from`), filling the gaps; `from` bottom weaves from the bottom edge                                                                                                                                                       | fade    | wipe from the top      |
| `pull-print`       | entrance         | `paper` #f3eee3, 1400                                                          | a sheet (an overlay in `paper`) is laid on over the first 20 %; the element shows mirrored through it (the block inked), the sheet goes opaque and the element turns the right way under it; then the sheet peels off towards the viewer from its top edge (`rotateX` to −85°) and is gone                                                                                                                                                       | fade    | wipe from the bottom   |
| `cut-unfold`       | entrance         | `axis` vertical / horizontal, 1000                                             | the element shows only its first half (left, or top) while a ghost copy clipped to the other half lies folded over it (turned 180° about the axis, a little shaded); after 30 % the copy swings open about the axis in perspective (`settle`) and the element is whole at the end                                                                                                                                                                | fade    | Split                  |
| `fold-unfold`      | entrance         | `panels` 3 (2–4), `axis` y / x, 1200                                           | as `cut-unfold` with `panels` panels: the first shows, then each next panel (a ghost copy clipped to it) unfolds from lying over the one before about their shared crease, in turn, overlapping by a third, shaded while it turns                                                                                                                                                                                                                | fade    | fade                   |
| `tile-flip`        | entrance         | `tiles` 8 (a side), `order` diagonal / spiral / rows / random, 1400            | mask (`signatureMask`): the box as `tiles` × `tiles` tiles, each opening from its vertical centre line outwards (a tile turning edge-on to face-on) over 35 % of the run, the tiles in `order`                                                                                                                                                                                                                                                   | fade    | fade                   |
| `lead-light`       | entrance         | `panes` 12, 1600                                                               | the element fades in dark: every pane (a seeded Voronoi cell of the box) is an overlay whose backdrop filter darkens and greys the glass under it, so the leading reads first; then the panes light one after another in seeded order (each overlay fades in 8 % of the run) while the element brightens past its own and settles (backlit glass)                                                                                                | fade    | fade                   |
| `paint-fill`       | entrance         | `line` 0.35, `regions` 10, 1600                                                | the element fades in as line art: region overlays (seeded Voronoi cells) whose backdrop filter thresholds the picture at `line` (grey, `brightness(0.5/line)`, `contrast(12)`); then the regions take their colour one after another, largest first, each overlay fading out                                                                                                                                                                     | fade    | fade                   |
| `pattern-grow`     | entrance (group) | `fold` 8, `stagger` 120, 1200                                                  | on a group (members): the children by ring (their distance from the group's centre, rings parted where the distances jump) and within a ring by their sector of `fold` (the motif, then its rotations), each scaling in from half its size, rings `stagger` apart, fitted to the run; on another element, a star clip of `fold` points grows from the centre ring by ring, turning half a sector into place, until it covers the box             | fade    | fade                   |
| `backlight`        | entrance (group) | `part` auto / screen / figure, `from` (side), 1500                             | a lone element is the screen: it lights up warm (brightness from 0.1 and sepia from 0.6 to past its own and back) over the first 55 %; on a group (members), its largest child is the screen (the first 800 ms of the run) and the other children are silhouettes that slide in from the nearer side and swing on their top edge, damped, after it                                                                                               | fade    | fade                   |
| `halftone-develop` | entrance         | `cell` 10 (px at 1080), `angle` 45, 1400                                       | mask: a halftone screen at `angle` whose dots grow from nothing until they merge into continuous tone exactly at the end; the mask keeps at least 4 px a cell (a cell grows on large elements) and at most 480 px on its long side                                                                                                                                                                                                               | fade    | fade                   |
| `dab-in`           | entrance         | `shape` dab / dot, `size` 2.5 (% of the width), 1400                           | mask: seeded dabs (short strokes at seeded angles; `dot`: round dots, pointillist) on a jittered grid, each arriving at its own seeded moment, so the picture builds up dab by dab                                                                                                                                                                                                                                                               | fade    | fade                   |
| `spray-in`         | entrance         | `stencil` off, `from` left, 1000                                               | mask: a spray cone passes along the element's long axis in three serpentine bands from `from`, speckled, soft at the band's edges; with `stencil` the paint builds up as speckle over the whole element at once (the edge is the element's own, hard)                                                                                                                                                                                            | fade    | wipe from `from`       |
| `pixel-resolve`    | entrance         | `from` 32 (px), `steps` 6, 900                                                 | the element pixelated in blocks of `from` px, halving each step to none (`steps` holds); SVG pixelation filters (`feFlood`, `feTile`, `feMorphology`) drawn by MotionParts with the carve's ids (`gc-<id>-<k>`), stepped through by the frame field `carve`                                                                                                                                                                                      | fade    | fade                   |
| `key-block`        | entrance         | `blocks` 3, 1800                                                               | filters and plates: the key block first (grey, high contrast, bright: the line only) over 30 %, then `blocks` colour blocks print in turn, each landing a little misregistered (the `plates` field, seeded offsets) and sliding into register while the colour, contrast and brightness step back to the element's own                                                                                                                           | fade    | fade                   |
| `iso-build`        | entrance (group) | `rise` 40 (px at 1080), `stagger` 90, 1000                                     | on a group (members): the children back to front (the highest bottom edge first, then left to right), each rising `rise` from below its place and fading in, `overshoot`, so it settles with a small bounce; a lone element rises the same way                                                                                                                                                                                                   | fade    | fly in from the bottom |
| `glitch-in`        | entrance         | `slices` 6, 450                                                                | 300 ms of glitch on 60 ms frames, then it locks: horizontal slices appear in seeded order, each first a seeded part of its width (a clip polygon), while the element jumps sideways and its colour plates split horizontally (`plates`) and the hue jumps; the visible area only grows, so it never flashes                                                                                                                                      | fade    | fade                   |
| `crt-on`           | entrance         | `scanlines` 8 (%), 700                                                         | a bright dot opens to a horizontal line (`sx`), the line to the full screen (`sy`), brightness falling from 3 to its own; faint scanlines (an overlay at `scanlines` % black) fade out over the last 30 %                                                                                                                                                                                                                                        | fade    | zoom                   |
| `smear-in`         | entrance         | `from` left, 360                                                               | flies in from `from` across 45 % of the run, stretched along its travel (1.6) and blurred, overshoots by a few px squashed (0.92) and settles                                                                                                                                                                                                                                                                                                    | fade    | fly in from `from`     |
| `stomp`            | entrance         | 450                                                                            | three held frames (`steps`): from 130 % to 112 % to its size, with a hard shadow (`hard`) of 12, 8, then 4 px; the page jolts 3 px down on the landing frame; at the end the shadow is the element's own                                                                                                                                                                                                                                         | fade    | zoom                   |
| `scroll-unroll`    | entrance         | `axis` x / y, `from` left, `rod` #6b4423, 1600                                 | an inset clip opens from `from` (`axis` x: left or right; `axis` y, a hanging scroll: the top, or the bottom with `from` bottom; `glide`) while a rod (an overlay beside the element, a shaded bar a little longer than the paper) rides the opening edge and fades at the end                                                                                                                                                                   | fade    | wipe from `from`       |

**Families** (`data/families.json`, auto-animate v3's pools): the ids were already in
their family's slots as planned ids (played as their fallbacks until now); this batch adds
`pull-print` to relief-print and screen-print, `lead-light` to tile-glass-ceramic,
`halftone-develop` and `paint-fill` to comics, `glitch-in` to digital-neon, pixel-retro and
kitsch-web, `crt-on` to pixel-retro and kitsch-web, `spray-in` to neo-brutal,
`scroll-unroll` to ink-wash, `key-block` to relief-print, `iso-build` to toy-clay and
vector-3d, `fold-unfold` to fold-cut and `dab-in` to folk-painting's pictures. Re-planning
the affected families is a run of the tool (7.9) with `--family`.

**Not built:** `stitch` by colour region (the mask has no picture; rows only) and the
satin and running kinds along outlines; `weave`'s over-and-under shading; `halftone-develop`'s
`keep` (a static page must equal the final state); `tile-flip`'s gold seams; `key-block`'s
bokashi gradient on skies; `pattern-grow` guessing the fold from the shapes (it is a
parameter); `lead-light` and `paint-fill` reading the picture's own leading and regions
(the regions are seeded cells); `spray-in` along the element's outline; PowerPoint's
Checkerboard and Dissolve In (9.4).

Acceptance (`animation/signatures.test.ts`, `export/video/fields.test.ts`, pptx-artboard
`motion.test.ts`, templates `motion-validate.test.ts`): `every signature effect ends at
rest`, `stitch stitches serpentine rows with a band of half stitches ahead`, `weave hangs
the warp, then passes the weft row by row`, `pull-print shows the block mirrored under the
sheet, then peels the sheet away`, `cut-unfold swings the folded half open about the axis`,
`fold-unfold unfolds each panel in turn about its crease`, `the signature masks reach full
coverage exactly at the end and are seeded`, `tile-flip opens tiles in their order`,
`halftone dots grow from the cell centres`, `lead-light and paint-fill light their regions
one after another`, `pattern-grow builds a group ring by ring`, `backlight lights the screen,
then swings the silhouettes in`, `pixel-resolve halves its blocks each step`, `key-block
prints the key, then registers each block`, `iso-build raises a group back to front`,
`glitch-in locks after 300 ms and never shows less than before`, `crt-on opens a line to the
screen`, `smear-in stretches along its travel and overshoots`, `stomp steps down with a
shrinking hard shadow and jolts the page`, `scroll-unroll opens behind a travelling rod`,
`the signature effects fade under reduced motion and are listed in the PowerPoint notice`,
`the signature mask module is exported only when a page uses it`, `the runtime fits the
14 KB budget`, `a ghost is clipped and filtered in video`.

### 9.18 Hand-made flagship websites, batch 2 (2026-10-22)

One flagship website per family that had a website template and no hand-made flagship,
choreographed with the scroll vocabulary of 9.11 (best-designed English or multi-page
template first). Each page: the hero arrives on load and fades on scroll, its pictures take
parallax, links and buttons take hovers, the current page's nav and footer link go to the
page's top section and calls to action link to sections (in-page or on another page), and
one signature scroll moment. Marked hand-made as in 9.16 (`motion` keeps only `family`).
Layout, text and pictures are untouched; where a scroll piece needed a band, existing
top-level elements were wrapped in `role: section` groups (listed per template in the
batch's review page).

| Family             | Flagship                                     | Signature scroll moments                                                            |
| ------------------ | -------------------------------------------- | ----------------------------------------------------------------------------------- |
| dye-cloth          | `website-kuala-lumpur-bingkai-senja-g10608`  | a picture dyed from grey (`colour-in`); the page takes an orange dye; a pinned list |
| tile-glass-ceramic | `website-dakar-clay-common-g6157`            | items turned over like tiles in a pin; glaze (`drip`) scrubbed on a picture         |
| toy-clay           | `website-playful-modular-homes-g6142`        | a picture dropped by scroll; a card built up; a meeting time read as a clock        |
| folk-painting      | `website-local1000-saas-landing-hero-g20270` | pinned figures counting; pinned timeline points; a comparison table filled by row   |
| architecture       | `website-hoian-courtyard-notes-g8606`        | the colour bands as a sticky stack; a courtyard plan drawn while pinned             |
| swiss              | `website-small-shop-ledger-g8087`            | ruled rows unmasked while the sheet is pinned, fees counting; a lens on the figure  |
| constructivist     | `website-kiln-ledger-g10077`                 | a block pasted on a diagonal and the page flooding orange; column rules drawn       |
| art-nouveau        | `website-jamaica-clay-nature-lab-g8297`      | a picture opening by `iris`; rows by scroll; the page darkening into the night blue |
| pop-maximal        | `website-conti-col-fiato-g12455`             | the hero pinned while its giant 3 spins; an orange beat for one verb                |
| signage            | `website-night-atelier-cairo-g8374`          | a shop board pinned and its lines put up; a picture's shutter (`blinds`)            |
| vector-flat        | `website-one-hour-out-g12592`                | a picture opened by `iris`; jobs dealt; a pinned timetable                          |
| vector-3d          | `website-foldroom-home-studio-g12569`        | a pinned gallery of flipping cards; a shelf standing up; a mint page turning white  |
| comics             | `website-scotland-half-time-kitchen-g12547`  | a bowl dropped by scroll; menu rows banking in (`skew-settle`)                      |
| atmosphere         | `website-ireland-bread-workshop-g6358`       | the stages pinned; a picture clearing like steam; the page warming at the close     |
| professional       | `website-restaurant-landing`                 | dishes served one by one while pinned; a timeline drawn; private-room figures       |

`shader-bg` is on two heroes (vector-3d `mesh-gradient`, atmosphere `film-grain`).
kitsch-web, meme and the other families without a website template have no website
flagship; geometric-ornament keeps `website-marrakech-pattern-prompts-g4276`.

Lessons for the engine, found while making them: a `scroll-scrub` of `draw-on` never hides
its line (the scrub compiles without the stroke's route; lines take `wipe`); a `scroll-value`
over a band near the page's end never reaches the written value (its passage cannot finish;
`over: 'page'` or a pin does); an entrance scrubbed in a pin is hidden while its section
scrolls in, so a pinned section keeps its heading as a normal reveal; `grid-slide` scrubbed
on a wide group only shifts it by one unit (it does not hide it before its slice); and the
HTML export writes a linked element inside a linked group as nested anchors, which the
browser un-nests, so the inner element lands outside its group (about 120 templates have
that structure; the signage flagship drops the inner link).

Acceptance (`flagship-motion-crafts.test.ts`): `<family>: <id> is hand-made, so
auto-animate skips it` for each row.

### 9.19 Flagships take the built signatures (2026-10-22)

The hand-made flagships (9.16 and 7.11) were choreographed before the signatures of 9.17
existed, so their designers stood in for them. Where the real signature reads clearly
better, it now plays instead; each designer's order, delays and intent are kept, and only
the effect, its parameters and, where the signature needs it, its duration change. Every
swap was looked at before and after (`tools/motion-frames.mjs`). The templates stay
hand-made (no `motion.version`); a `motion.palette` gains the new ids.

| Template                                                        | Element (page)                                        | Was                   | Now                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------- | --------------------- | -------------------------------------------------------------------- |
| `presentation-porchlight-commons-g8698`                         | `art-0` (1), `art-1` (4)                              | `row-build`           | `stitch` cross, then running; `cell` 8, rows from the top            |
| `presentation-singapore-prompt-weave-g4125`                     | `art-2` (1), `art-0` (3, 6)                           | `row-build`, `blinds` | `weave`; page 6 weaves from the bottom                               |
| `presentation-kogut-market-workshop-g13015`                     | `e40` (2), `e71` (6)                                  | vertical `blinds`     | `fold-unfold` (4 panels), `cut-unfold`                               |
| `website-marrakech-pattern-prompts-g4276`                       | `art-0` (pages 1–3)                                   | `iris`                | `pattern-grow`, `fold` 8, 12 and 6 after each picture's own symmetry |
| `presentation-community-screen-class-project-g6436`             | `signature`, `quote-art`, `detail-art`, `closing-art` | `spotlight`           | `backlight` (the screen); the portraits of page 5 keep `spotlight`   |
| `presentation-shanghai-cloud-route-g6346`                       | `cloud-panorama` (1), `cloud-sky` (6)                 | dry `brush-reveal`    | `dab-in`, `size` 5 and 6                                             |
| `presentation-local1000-optometry-practice-patient-deck-g20045` | `spectacles` (1), `trial-frame` (3)                   | `row-build`           | `halftone-develop`, linear, so the dots grow across the run          |
| `story-local1000-cybersecurity-tips-phishing-g20681`            | `screen-frame`                                        | `row-build`           | `crt-on`                                                             |
| `presentation-iznik-lale-woven-trade-g9176`                     | `e182` (1)                                            | `drip`                | `tile-flip`, 6 tiles in random order                                 |
| `presentation-dot-retro-futurism-space-tourism-g9394`           | `art-hero0` (1), `p4-ph1`…`p4-ph4` (4)                | `iris`                | `crt-on` (900 ms), `glitch-in`                                       |
| `presentation-wien-film-table-g8436`                            | `context-art`, `section-material`, `inventory-art`    | `iris`                | `dab-in` `shape` dot, 1400 ms                                        |
| `presentation-naghsh-ceramic-wayfinding-g9321`                  | `e323` (5)                                            | `iris`                | `paint-fill`, `line` 0.2 (lines only, no dark fields), 1600 ms       |
| `presentation-durban-tiny-game-g12618`                          | `agenda-tool-oval` (4)                                | `iris`                | `halftone-develop`, 1000 ms                                          |
| `presentation-bakery-quarter-g6231`                             | `e2` (3)                                              | `iris`                | `pull-print`: the deck now carves, inks and pulls                    |
| `presentation-inkblot-specimen-g13297`                          | `image-287` (6)                                       | `plate-register`      | `pull-print`; the other pages keep the family's plates               |

**Kept** (the stand-in reads better): `presentation-local1000-optometry-practice-patient-deck-g20045`'s
`acuity-paper` keeps `row-build` (a near-white sheet: a halftone would not show, and rows
suit an eye chart); the phishing story's `email-card` keeps `row-build` (`pixel-resolve`
of a flat card shows only its corners); `presentation-civic-compass-walk-g12279`'s
buildings keep `build-up` (on a flat site plan a block growing from its base reads as a
building; `iso-build` slides it up and bounces); `presentation-alberta-living-ornament-g7026`
keeps `iris` (art nouveau's own signature; `lead-light` reads as dark wedges on a façade
photo); the space-tourism porthole keeps `iris` (it is round).

**Found in the signatures** (left for the engine): `dab-in`'s mask is at most 240 px on its
long side, so on a full-width picture each mask pixel is about 8 px and the dabs have
stepped edges (larger `size` hides it); `tile-flip` in `diagonal` order on a tall picture
joins each column's slits into tapering streaks that read as `drip`, not tiles (`random`
or `rows` read as tiles); `paint-fill` and `lead-light` show hairline seams between their
region overlays; `pull-print`'s sheet is the element's box, not its crop, so on an oval
picture a square sheet is laid and peeled; folk-painting's family signature names
`dab-in` `shape: petal`, which the mask does not have (it plays as `dab`).

Acceptance (`flagship-motion-crafts.test.ts`): `the flagships play the built signatures
where their designers stood in`.

### 9.20 Gaps the flagship designers found (2026-10-22)

Found while hand-animating the flagships (9.16): ids of the catalogue the validator
rejected, a sheen that crossed empty space, a press that left the button behind, one
arrival per app screen and transition options the Animate panel could not set. Where a row
of section 2 or an earlier part of section 9 differs, this section is what is built.

**Effects the catalogue named but nobody registered.** `blur-in` (2.2, batch 1) and
`wiggle` (2.8, batch 2) were in the catalogue and in auto-animate's tables (which played
their fallbacks) but not in the build order, so they were never built. 9.8 says the H rows
of section 2 are built; three were not: the emphases `shake` and `glow-up` (2.8) and the
camera's `descend` (2.12). The first four are built now, each registered in
`AnimationEffect`, the registry, the `.glad` parser, the validator,
`data/motion-effects.json` and the Animate panel's catalogue:

| Effect    | Kind     | Params (defaults)                            | Built as                                                                                                                                                                                                                        | Reduced | PowerPoint (notice) |
| --------- | -------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------- |
| `blur-in` | entrance | `blur` 12 (px, at most 16), `from` 1.04, 800 | from blurred and `from` times its size to sharp, `settle`; the fade is done by 40 %                                                                                                                                             | fade    | fade                |
| `wiggle`  | emphasis | `angle` 3 (°), 600                           | two quick turns, `angle` to a seeded side and as far to the other, back to rest, `ease-in-out`; as a loop it wiggles at the start of each period and rests for the rest of it (a 2 s loop: 600 ms of wiggle, 1.4 s still)       | none    | teeter              |
| `shake`   | emphasis | `amount` 8 (px at 1080), `page` off, 330     | four jolts on twos (12 frames a second): `amount` sideways, then 75 %, 50 % and 25 % of it the other way each time, with a seeded vertical third of each; then at rest. `page` jolts the page (the `shake` frame field) instead | none    | teeter              |
| `glow-up` | emphasis | `level` 1 (1–4), 500                         | brightness steps up to `1 + 0.15 × level` with a glow in the element's colour of `4 × level` px over the first 20 %, holds to 70 % and settles back (`settle`): galaxy-brain panels each take the next level                    | none    | pulse               |

`descend` stays open: it needs a page taller than its frame that the camera travels down,
which no player has. The other catalogue ids without a module are not claimed as built
anywhere and stay planned (auto-animate plays their fallbacks): `brush-write`, `scan`,
`contour-rise`, `gate-weave`, `neon-hum`, `grid-scroll` and the camera's `rack-focus`.
`scroll-reveal` is how a website plays its entrances, not an id (9.7).

**Sheen on text follows the glyphs.** On a text box the band no longer crosses the box: it
lights the letters only. MotionParts draws a copy of the text (TextBody with `sheen`, the
same layout, inert, `aria-hidden`, without links, paragraph indices, shadows, strokes,
decorations or highlights) over the text, its glyphs transparent, and each run of the copy
carries the band as a background clipped to its glyphs (`background-clip: text`), sliced
per line (`box-decoration-break: clone`), so every line is swept at once whatever its
length and nothing lights the empty box around it. The band is moved by the `mark` field
(the run's `background-size`, as the highlighter's): it sits at the right end of the run's
background, which grows from nothing until the band has left the run, so the player and
its budget are unchanged; at rest the background is empty (static exports and a renderer
without text clipping show the text as it is). The band takes `band` (5–40 %) of the
background at its right end, at `angle`, white at 75 %: it is narrow as it enters a run and
about `band` of the run's width as it leaves (a background in % cannot hold a band of fixed
width that leaves every run at once). Each run of a line has its own band. The effect gives both parts (`sheen`, the box band, and
`sheen-text`); a warped text, a shape, a picture or a group keeps the box band (a picture's
masked by its alpha, 9.14), and `hover-tilt`'s sheen is always the box band.

**A press presses the whole button.** A button is usually a shape with a label (and maybe
an icon) drawn over it as separate elements, and only the element under the pointer used
to press. Now `buildTimeline` groups them (`animation/press.ts`): an element's _button_ is
the smallest element under it in the same list (the page's or its group's, earlier in it,
so drawn below) whose box holds its box within 1 px and that can be a button: not text or a
line, not hidden, not the page's ground, texture or border (`deco`), and at most half the
page's area. The **root** of a pressed text is its button (a text on nothing presses
alone); any other pressed element is its own root. A root's press group is the root and
every element whose button it is and that is not a root itself (its label, its icon, a
second line): a press on any of them presses all of them, each about the root's centre, so
the label stays in place on its pill. The members that have no `tap-press` of their own
play the root's (else the first pressed member's, in document order) as steps of their
own. Each step carries `on`, the ids whose press plays it (the hooks bind it to all of
them; the sampler presses it when any of them is pressed), and its `origin`. A pill
pressed on a card does not press the card (the pill is its own root); a pressed title
lying straight on a card presses the card with it. Templates may still group a button's
parts (a group with `tap-press` presses as one, 9.15). A shared link target is not used
to join elements: in the app templates only 130 of 992 pressed labels share their shape's
link, and two buttons to one screen are separate buttons.

**The link carries the arrival.** A screen that is both a tab and the target of a button
(a Send or a Cart screen) had one transition for both. A page link may now carry its own:
`ElementLink` `{ page, element?, transition?: { effect, duration?, params? } }` (a
`TransitionEffect`, its duration in ms, else the effect's own default; the same params as
a page's). `arrivalQuery` reads the link of the element the link is on (`via`): with a
transition, going to that screen plays it, going back to an earlier screen its back form
when it has one (`shared-axis`, `container-transform`) and else the form itself (the link
was written to play it); a `container-transform` grows from the tapped element as before.
Without one, the screen's own transition and its back form stay the fallback (9.12). So a
tab bar's links carry `fade-through` while the Send button's carries `shared-axis` or
`container-transform`, and the Send screen's own transition is what any other link plays.
The `.glad` parser drops a malformed link transition and keeps the link; the validator
reports it (an id that is not a transition, a duration outside 100–3000 ms, malformed
params, or a transition on a web link). Run links (in a text's runs) have no transition.
It stays on the link when the pages get new ids: a template opened or added, a page
duplicated (`a page link keeps its transition when its page gets a new id`, `utils/pages.test.ts`).
Decks, websites (9.5, 5) and PowerPoint ignore it. Not built: setting it in the link
popover (it needs new UI text); templates write it.

**Transition options in the Animate panel.** The params built in the 2026-10-22 review and
in 9.12 have controls under the page transition's duration (MotionParams, as the camera's):
`fade` _Through_ (none / black), `wipe`, `push`, `cover` and `uncover` _Direction_ (from
left, right, top or bottom; `wipe` defaults to left, the others to right), `shared-axis`
_Axis_ (horizontal, vertical, depth). Their defaults are the transitions' registry params,
so a default is written as nothing. Changing the duration keeps the params; picking
another transition drops them; Apply to all pages copies them. `fade`'s `white`, `circle`'s
`fill` and `rotate`, `wipe`'s `angle` and `push`'s `fade` (2.11) are still not built.

**Runtime.** The hooks bind a press to its step's `on`; nothing else in the exported
runtime changed. Measured (2026-10-22, gzip, unminified): the base runtime with every piece
and the scroll module is 14,177 bytes (14,144 before), under the 14,336 budget.

Acceptance (`animation/gaps3.test.ts`, `animation/hooks.test.ts`, templates
`motion-validate.test.ts`, `export/gladoffice-file.test.ts`): `blur-in comes into focus
from slightly larger`, `wiggle turns twice to a seeded side and rests; as a loop it rests
after 600 ms`, `shake jolts four times on twos and rests; page shakes the page`, `glow-up
steps up by its level and settles`, `every catalogue id claimed as built is registered`,
`the new effects are listed in the PowerPoint notice and fade or stop under reduced
motion`, `sheen on text sweeps the glyphs line by line and is empty at rest`, `pressing a
label presses the button under it about the button's centre`, `a pressed button presses
the labels on it`, `a pill on a card presses without the card`, `the hooks press every
element of a press group`, `a link's transition plays going there and its back form going
back`, `without a link transition the screen's own plays`, `link transitions survive the
parser; malformed ones are dropped`, `a link transition is validated`, `the panel offers
the transition options and changing the duration keeps them`, `the runtime fits the 14 KB
budget`.

### 9.21 Website flagship fixes (2026-10-22)

Found while hand-animating the website flagships. Where 9.11 or an earlier section differs,
this section is what is built.

**A link inside a linked element.** About 120 templates (mostly websites and apps) put a
linked element in a linked group (a card that opens its page with a button of its own).
The HTML export wrote nested anchors, which the browser pulls apart, so the inner element
landed outside its group. Now the innermost link wins: `renderPageMarkup` turns links into
anchors from the inside out, and an element that holds a link is not an `<a>` but keeps
its place with `role="link"`, `tabindex="0"`, `data-href` (and `data-blank` for a web
address) and a pointer cursor. A small runtime (`export/html/links.ts`, `artboardLinks`,
only in pages whose markup has one) follows it on a click outside the inner links and on
Enter, by clicking a real anchor it adds for the moment, so the deck's slide links, a
site's in-page links and Present's frame (which only follows anchors) see an ordinary
link; it listens in the capture phase and stops the original event, so a deck does not
also turn the slide. The editor's own Present follows the innermost link already.

**A scrubbed draw-on hides its line.** `scroll-scrub` compiled its `of` without the
element's stroke (`route`, `drawn`; `parts.ts` `strokeOf`, which entrances use), so a
shape's outline had no page-px length, and the scroll module made animations only for
steps with keyframes of their own, so a draw-on (which moves only its stroke and fill
parts) was never animated and its line always showed. Both are fixed: a scrubbed draw-on
draws exactly as the entrance does, by the scroll.

**Windows end at the end of the page.** A window that would end below the last scroll
position (the page's height as designed, plus its pins, less the viewport) ends there
(`scrollMath(pins, vh, H)`; the sampler's `view.page`, else the page's height): a
`scroll-value` over a section near the page's bottom reads as written at the end of the
page, and a scrubbed entrance there finishes. A window that would start after that point
starts and ends there.

**A pinned section never arrives empty.** Steps in a pinned section follow the pin's
progress, so before the pin starts (while the section scrolls in) every scrubbed entrance
in it showed its first frame, and a section of entrances arrived empty. Now a step whose
slice starts at the pin's start (`from` 0) plays from the section's arrival: its window
starts one viewport before the pin (the section's top at the viewport's bottom) and still
ends at its slice's end (`w[1]` −1 in pin progress, scaled by the pin's length). Steps of
later slices wait, showing their first frame, for their turn, which is what a slice means.

**`grid-slide` scrubbed** moves as the entrance does: `units` grid units (a column, 1/12 of
the page by default) along its axis, whatever the element's width. This is by design (the
effect is the grid's step, 2.2); to carry a wide group across the page, scrub `path` or
`block-slam`, or raise `units`.

**Runtime.** The base runtime with every piece and the scroll module is 14,265 bytes gzip
(14,177 before: the end of the page and the arrival in `scrollMath`, parts-only steps in
the scroll module), under the 14,336 budget; the link runtime is outside it, in a page only
when it needs it.

**A link that repeats its group's link** (owner decision, 2026-10-29). Most links inside
linked elements (1,347 of 1,451 in 398 templates) go where the element around them goes: a
button group and its label linked to the same page. The export drops such an inner link (the
same page and element, or the same web address), so the element around it is an ordinary
`<a>`: middle and Ctrl/⌘ clicks open it in a new tab and its address can be copied. Only an
inner link to another place keeps the `role="link"` fallback above; links a user nests on
purpose are theirs.

Acceptance (`export/html/html.test.ts`, `export/html/links.test.ts`,
`animation/scroll.test.ts`, `animation/scroll-dom.test.ts`): `a link inside a linked group
is the only anchor; the group links by keyboard and click`, `an inner link to where its group goes is dropped and the group is the anchor`, `a group around a link follows
its own link on a click outside it and on Enter`, `only pages with a link around links
carry it`, `a scrubbed draw-on hides its line and draws it by its length on the page`, `the
scroll module draws the stroke of a step that moves only its parts`, `a scroll value near
the page bottom reads as written at the end of the page`, `the first slice of a pinned
section plays while the section comes in`.

### 9.22 Signature effect fixes (2026-10-22)

Found on the flagships after 9.17. Where 9.17 differs, this section is what is built.

- **`dab-in`'s mask scales with the element:** its long side is a third of the element's,
  from 240 to 640 px (it was capped at 240, so a full-width picture showed its dabs' edges
  in 8 px steps); a 21-frame sprite then stays under 16,384 px wide.
- **`tile-flip`'s tiles are square:** `tiles` counts them across the shorter side and the
  longer side gets as many as keep them square (at most 24), so the default `diagonal`
  order reads as tiles on a tall or wide picture instead of tapering streaks; `spiral` is
  centred on the box, `rows` runs across the longer rows.
- **`paint-fill` and `lead-light` regions overlap by 1 px:** each region's clip grows by a
  pixel away from its centre (`calc()` in the polygon), so no hairline of the element shows
  between neighbouring regions while they are filtered.
- **`pull-print`'s sheet takes the element's outline:** the overlay is clipped as the
  element is drawn: a shape by its outline, a picture by its mask or corner radius
  (`EffectContext.clip`, a CSS `clip-path`; `parts.ts` `outlineClip`).
- **`dab-in` `shape: petal`** (folk-painting's pictures) is built: teardrop strokes at
  seeded angles all round, as one-stroke folk painting lays petals; the Animate panel offers
  it as _Petals_.

Acceptance (`animation/signatures.test.ts`): `dab-in's mask scales with the element`,
`tile-flip's tiles are square on a tall picture`, `regions overlap by a pixel`, `pull-print's
sheet is clipped to the element's outline`, `dab-in paints petals`.

### 9.23 Hand-made flagship websites, batch 1 (2026-10-22)

Owner request: one flagship website per family of the photography, painting, drawing,
printmaking and paper-and-craft groups, choreographed by hand with the scroll vocabulary of
9.11 and 9.13, as a web motion designer would. Each is the family's best-designed website
(English and multi-page where the family has one), hand-made as in 9.16 (no
`motion.version`). Every page follows one plan, used with restraint:

- the hero arrives on load with the family's signature on its picture, then fades as it
  leaves (`scroll-fade`, opacity 0, 48 px up, over 0.9 viewports) while its picture drifts
  (`scroll-parallax`);
- one signature scroll moment a page: a pinned section whose parts play in their slices
  (`pin-scrub` with `scroll-scrub` steps), a sticky stack of opaque cards, a value counted by
  the scroll inside a pin, or a picture scrubbed through a key-frame reveal (`colour-in`,
  `focus-in`, `iris`, `wipe`, `row-build`, `plate-register`, `card-flip`, `fold-up`, `carve`);
- the page colour shifts (`scroll-theme`) only where the page shows between bands, and only
  to a palette colour;
- parallax on large pictures; `hover-underline` on nav and footer links, `hover-fill` on
  call-to-action labels, `hover-lift` on cards, `hover-zoom` on card pictures;
- links to sections (`{ page, element }`): a site's overview links to the section that
  tells the rest, on its own page or another.

Layout, text and pictures are untouched. Flat layouts had their bands wrapped in
`role: section` groups (children keep their places) where a pin, a stack or a band needs
them: a pin holds a top-level group, and a sticky stack's cards are item groups inside one
parent section. Hero buttons whose group and label both carried a link keep one of the two
(below).

| Family             | Flagship website                                    |
| ------------------ | --------------------------------------------------- |
| photo-editorial    | `website-local1000-casa-falesia-ocean-light-g20083` |
| photo-aerial       | `website-maker-departures-g6150`                    |
| photo-film         | `website-nonna-pina-gelato-tl010`                   |
| photo-process      | `website-pune-attention-room-g10229`                |
| watercolour        | `website-weather-walk-club-g8096`                   |
| gouache            | `website-local1000-ecommerce-shop-hero-g20340`      |
| oil-paint          | `website-after-hours-supper-g6518`                  |
| pastel-crayon      | `website-small-sky-club-g10628`                     |
| classical-painting | `website-nigeria-small-shop-ledger-g8469`           |
| quiet-minimal      | `website-pantry-notebook-table-g6570`               |
| pencil             | `website-india-joinery-interiors-g8154`             |
| pen-line           | `website-new-zealand-field-notes-g6351`             |
| chalk              | `website-south-africa-after-school-table-g4061`     |
| doodle-cartoon     | `website-mango-yard-family-weekend-g12680`          |
| technical          | `website-woven-family-day-g10135`                   |
| natural-history    | `website-southern-field-trip-g8265`                 |
| relief-print       | `website-dog-field-club-g8165`                      |
| intaglio           | `website-steady-shop-controls-g6343`                |
| screen-print       | `website-lantern-fold-weekend-g10059`               |
| newsprint-xerox    | `website-south-africa-hand-to-hand-g4140`           |
| ephemera           | `website-brno-ticket-walk-g8261`                    |
| paper-layers       | `website-workflow-stage-studio-g6498`               |
| fold-cut           | `website-little-makers-yard-g6330`                  |
| collage-scrapbook  | `website-aotearoa-letter-fair-g8441`                |
| stitch-textile     | `website-loose-thread-writing-g10705`               |
| weave-knit         | `website-shetland-fair-isle-knitting-trust-g14731`  |

photo-studio, ink-wash and cartographic keep their flagships (9.16,
`website-india-river-field-atlas-g6644`); photo-cinematic, impressionist and expressive have
no website template. ephemera has no English website (the Czech one was chosen).

Found while making them (since fixed: nested links, the scrubbed and dashed draw-on, empty
pinned sections and late values in 9.21, the signatures in 9.22, the rest in 9.24):

- **Nested links in the HTML export.** A linked group (a button) holding a linked text
  writes an `<a>` inside an `<a>`; the browser closes the outer link and the label falls out
  of its button (an empty button, or a label at the top of the hero). The exporter should
  unwrap the inner link; these flagships keep the link on one of the two.
- **Hero buttons near the fold wait for a scroll.** An auto entrance in view at load but
  below the reveal's 85 % line plays only after a scroll, against 6.1 ("elements in view at
  load play with the hero").
- **`scroll-scrub` hides its effect's own `from`.** The window's `from` and `to` take the
  names, so a scrubbed `wipe` keeps its default side, `colour-in` its grey, `drop` and
  `scale-in` their defaults. A scrubbed effect that starts at opacity 0 hides a picture
  before its pin starts; a negative window `from` (−0.25) shows it greyed or blurred at the
  pin's start.
- **`scroll-scrub` of `draw-on` on a line does nothing**: the scrub compiles it without the
  element's route, so it falls back to stroke parts the scroll module does not play.
  `draw-on` (entrance or scrubbed) also does not hide a dashed or dotted stroke; rules are
  wiped.
- **Pins and page-tall decoration.** A pin moves only the top-level elements that start
  below it, so a page-tall frame or rectangle stays where it is while the page below the pin
  runs past it, and a pinned band much shorter than the viewport shows the page's ground
  below it for the whole pin. Such pages (ledger frames, full-height colour columns) have no
  pins.
- **`fixed-backdrop`** does nothing on a picture as tall as the page (no travel).
- **`scroll-theme`**: the first theme of a page cannot `blend` (nothing to blend from; it
  jumps), and a theme on a section near the page's end never reaches the viewport's centre.
- **Counted values**: `scroll-value` and `count-up` find no number in "45-minute sample
  programme" or "NZD 65, 2 h" (a number before a hyphenated word or before ", 2").
- **Signatures not built**: `pull-print` (intaglio), `scan` and `halftone-develop`
  (newsprint-xerox), `cut-unfold` (fold-cut), `stitch` (stitch-textile), `weave`
  (weave-knit), `wiggle` (doodle-cartoon's loop) are in the catalogue but not registered (the
  validator rejects them); `row-build`, `blinds`, `wipe`, `torn-reveal`, `diagonal-wipe`,
  `fold-up` and `card-flip` stand in. `plate-register` has no distance setting, so its
  12–24 px offset is a thin fringe on large pictures.

Acceptance (`flagship-motion-crafts.test.ts`): `<family>: <id> is hand-made, so
auto-animate skips it` for each website.

### 9.24 Website flagship fixes, part 2 (2026-10-22)

The rest of the engine findings of 9.23. Where 6.1, 9.11 or 9.21 differs, this section is
what is built.

**The first viewport plays on load.** The page runtime's first check (on load) starts
every element whose top is inside the viewport, not only those above its 85 % line; from
the first scroll on, the line is 85 % again. Hero buttons just above the fold play with the
hero (6.1).

**A scrubbed effect's own parameters.** `scroll-scrub`'s `from` and `to` stay its window
(so files written before keep their meaning). The effect it plays (`of`) takes every other
parameter, and a parameter written `of.` and its name is the effect's even when the name
is `from` or `to`: `{ of: 'wipe', from: 0, to: 0.6, 'of.from': 'right' }` wipes from the
right, `{ of: 'colour-in', 'of.from': 'sepia' }` starts sepia. `of.` is the spelling to
write. (Nested objects would need
a new parameter type in the file, the parser and the validator; a prefix keeps parameters
flat.) The Animate panel still sets only `of`, `from` and `to`; templates write the rest.

**Before its window a scrubbed element shows its effect's first frame**, everywhere (the
exported page, the sampler, the editor's simulated scroll): a fade or a `colour-in` is not
there yet, a `wipe` is cut away, a `scale-in` is small. Inside a pin the first slice still
plays while the section comes in (9.21); a later slice waits in that first frame. To show a
picture before its pin starts, give it a slice from 0 or a window `from` below 0, or scrub
an effect that keeps it visible (`focus-in`, `ken-burns`, an emphasis).

**Pins carry everything that follows.** A pin (`pin-scrub`, `h-scroll`) lists the elements
it carries at any depth: each one that starts below its section (a group that starts below
is carried whole; one that reaches across the section's bottom is looked into), and each
one reaching from above the section's bottom to below it (a page-tall frame, a colour
column). Elements that stick by themselves (`fixed-backdrop`, `sticky-stack`) are left to
their stick. The carried elements move down with the pin as its section does (the scroll
module writes their `top`, their own place plus the pin's travel so far; the sampler adds
the same move), so they end the pin its length lower as before, while during the pin:

- what follows a band shorter than the viewport stays right below it, so no empty gap
  opens below a short pinned band (we chose this over pinning the band in the viewport's
  centre, which leaves gaps above and below it);
- a page-tall decoration stays put on the screen with the pinned section and runs on with
  the page after it; the part of it that the move uncovers is always above the viewport.

`at(y, v)` (scrollMath, the scroll module's `at`) gives a point's place as scrolled to `v`,
which the scroll reveal uses, so content carried into view during a pin reveals there. The
scroll module writes a carried element's `top` only when it changes. Because a carried
section is at its designed place until its pin starts, the page runtime measures the
in-page link targets (`id` `s-…`) before anything moves and scrolls a link (and a page
opened at an anchor, by Present's `data-anchor` or the address's `#s-…`) to `at(y)` of the
target, where it is once the pins above it have run.

**`fixed-backdrop` as tall as the page.** With `span: page`, an element with no room left
below it (its bottom at or below the page's) keeps up with the viewport to the end of the
page; the page's frame clips what passes its end. With `span: section` such an element
still does nothing.

**`scroll-theme`.** A theme's window is the half viewport before its section's top reaches
the viewport's centre (`[top, −1, top, −0.5]`); it is taken at the window's end and, with
`blend`, mixed in over the window. Windows end by the page's end like all scroll windows
(9.21), so a theme on a section near the bottom of the page is taken there at the latest.
When the first theme blends and the page's own background is a colour (`#rgb` or
`#rrggbb`), the page's colour is a theme of its own from the start, so the first one blends
from it; on a page with a gradient or a picture the first theme still changes at once.

**Numbers in words** (`countToken`, docs/spec/editors.md, Count up): a number followed by
a hyphen and a word (`45-minute`) counts, as before; a figure may now be a longer text that
opens with its number (only signs, currency and spaces before it: "45-minute sample
programme"), and `scroll-value` counts the first number of a text of any length. An ISO
4217 currency code may stand right before the number ("NZD65"; "IPX7" is still a code). A
comma and a space after a number start a list, not a range ("NZD 65, 2 h": 65 counts;
before a four-digit number it is a date, "Nov 14, 2026"). The month and am / pm checks and
the count of other digits (phone numbers) look at the whole of a short text and at the words
within 24 characters of the number in a longer one. Auto-animate still counts only texts of
24 characters or fewer.

**`plate-register` `distance`.** The plates start `distance` % of the element's shorter
side away, give or take a third (seeded); 0, the default, keeps the standard 12–24 px. The
Animate panel offers it as _Offset (0: standard)_, 0 to 10 %.

**Runtime.** The base runtime with every piece and the scroll module is 14,244 bytes gzip
(14,265 before; the page colour now uses the windows' progress, and the carried elements'
places moved from fit to scroll), under the 14,336 budget. The first-viewport reveal and
the in-page links are in the page runtime, outside it.

Acceptance (`animation/web4.test.ts`, `animation/scroll-dom.test.ts`,
`export/html/runtime.test.ts`): `everything in the first viewport plays on load, also below
the reveal line`, `a scrubbed effect's own parameters are written with of. before them`,
`of- is read as of.`,
`an in-page link to a section below a pin goes where the pin places it`, `old files read
from and to as the window`, `before its window a scrubbed element shows its
effect's first frame`, `a pin moves the elements below its section whatever their nesting`,
`a pin carries nested elements below it in their groups`, `a page-tall decoration runs on
with the pinned section`, `what follows a short pinned band comes with it, so no gap opens
below it`, `a sticking element is left to its stick`, `a fixed backdrop as tall as the page
stays on the screen to the end of the page`, `the first page colour blends from the page's
own`, `a page colour near the page's end changes by the end of the page`, `a number before
a hyphen and a unit word counts, in a text of any length`, `a currency code before the
number and a list after it do not stop a count`, `codes, ranges and long sentences that do
not open with a number still do not count`, `plate register's distance scales with the
element`, `the Animate panel offers the distance`.

### 9.25 Hand-made flagships, round 2 (C) (2026-10-22)

Owner request: a second round of hand-made flagships for the graphic-design, digital,
animation-and-mood, humour and professional families, as 9.16 did the first: per family a
second presentation unlike the first flagship in subject, language and layout, and one
design piece (post, invitation, card, announcement or YouTube thumbnail) that plays as an
animated post or exports to video. The family's signature leads on several elements a page,
each page has one hero moment and differs from its neighbours, decks step on clicks where a
presenter talks, and plain `rise` and `fade` stay under about a third of a page's entrances.
Marked hand-made as in 9.16 (`motion` keeps `family` and `palette`, no `version`); motion
only, layout, text and pictures untouched.

| Family       | Second presentation                                             | Design piece                                              |
| ------------ | --------------------------------------------------------------- | --------------------------------------------------------- |
| pop-maximal  | `presentation-wroclaw-petla-g12470` (Polish)                    | `invitation-local1000-y2k-sleepover-glam-g20953`          |
| signage      | `presentation-park-route-case-g6556` (Chinese)                  | `announcement-nairobi-matatu-art-popup`                   |
| vector-flat  | `presentation-oaxaca-reading-tide-g12548` (Spanish)             | `social-post-local1000-renard-bleu-longues-nuits-g20906`  |
| vector-3d    | `presentation-barcelona-fold-to-last-g12350` (Spanish)          | `social-post-tabloo-collaboration-parcel-g7246`           |
| generative   | `presentation-local1000-case-study-nordic-noir-g20768` (Korean) | `social-post-westbrook-year-ahead-g5307`                  |
| comics       | `presentation-tongxi-family-quarter-g12674` (Chinese)           | `social-post-seguranet-defense-play-g13366`               |
| anime-game   | `presentation-irkutsk-neighbour-lights-g12571` (Russian)        | `youtube-apex-last-corner-g5255`                          |
| professional | `presentation-osaka-studio-quarter-g8451` (Japanese)            | `youtube-local1000-marathon-training-sub3-plan-g20107`    |
| art-deco     | none exists                                                     | `card-greek-observatory-star-party-g1215`                 |
| art-nouveau  | none beyond the flagship                                        | `card-local1000-50th-anniversary-art-nouveau-gold-g20610` |
| interface-ui | none exists                                                     | `announcement-neural-models-keynote-g1723`                |
| pixel-retro  | none exists                                                     | `invitation-local1000-gala-fundraiser-80s-neon-g20725`    |
| dark-gothic  | none exists                                                     | `youtube-fog-radio-garden-night-g7093`                    |
| atmosphere   | none beyond the flagship                                        | `invitation-honeysuckle-tea-ticket-g3035`                 |
| kitsch-web   | none exists                                                     | `card-sweet-sixteen-y2k-glitter` (borrowed)               |
| meme         | none exists                                                     | `youtube-voltara-capital-scoreboard-g13104` (borrowed)    |

neo-brutal, digital-neon, picture-book and surreal-dream have no template beyond their
flagships in these categories and are skipped. No template's styles or tags choose
kitsch-web or meme, so each plays on a borrowed piece whose own family is vector-flat and
professional: `motion.family` names the humour family, deliberately cheap (WordArt, pop-up
slams, PowerPoint blinds, on-threes clip-art and blink; a caption slam, a crash zoom held
like a reaction shot, a page quake and a deep fry). A YouTube thumbnail plays its motion
when presented or exported to video; auto-animate treated the category as print-first
(`skip: 'print-first'`) until 7.13 made it an intro category.

Ideas worth reusing: a sticker's offset outline popping a beat after its picture; a level
map whose zones pop as the route reaches them; dialogue typed with a caret in a quote
(visual novel); a hanging lantern dropped onto its hook, then `pendulum` to rest; a plotter
drawing laid down by `blinds` with many vertical slats in sequence, or a `wipe` from the
bottom at constant speed; `paint-fill` on ligne-claire drawings; a split-flap clock or
departure board (`flip-board`) on times, routes and prices; a Greek key traced corner by
corner as one meander from chained side wipes; frame sides opened from their middles by
`iris`; `fold-unfold` on a garment for a deck about folding; `cut-unfold` on an open book.

Found on the way (left for the engine). Two are bugs that show on many templates: the
character strips of `flip-board`, `odometer` and `decode` are invisible while they play,
because each strip inherits its grapheme's `-webkit-text-fill-color: transparent`
(`pieces.ts` sets only the strip's `color`), so the text is blank until it locks; and a
clip-based entrance (`iris`, `wipe`, `diagonal-wipe`) on a picture is overridden by a
`ken-burns` or `infinite-zoom` loop or the page camera's frame cover on the same picture,
whose `clip-path` keyframes fill from the page's start, so the picture shows whole at once
(the Oaxaca deck plays its irises without a camera, the marathon thumbnail its wipe without
Ken Burns). The others: `scale-in` declares only `from`, so pop-maximal's
card slot (`scale-in` with `rotate` 10) never turns; the named easings `steps(n)` and
`flicker(s)` of 1.4 are not accepted ids (only `on-twos` and `on-threes`), so a stepped wipe
cannot be asked for; `halftone-develop` with its default easing shows its dots only briefly
(9.19's flagships pass `linear`; these do too); `annotate` uncovers the element it is on, so
it needs a drawn mark in the template, and 2.5's `target` is not built; `lead-light` on a
light ornament starts as dark wedges (the art-nouveau card plays `iris` instead, as 9.19
found on a façade); `text-pop` by word on a tight display face (Bungee) closes the word gap
while the words overshoot; `pendulum` as an entrance has no fade, so it appears at its full
angle (drop it first, then swing it); the turntable's `glint` and the sheen are fine on SVG
pictures with transparent corners.

Acceptance (`flagship-motion-crafts.test.ts`, block `ROUND2_C`): `<family>: <id> is

### 9.26 Hand-made flagships, round 2 (B) (2026-10-22)

Owner request: a second round of hand-made flagships for the print, paper, craft, ornament,
building and graphic families, at the standard of 9.16: for each family (a) a second deck,
different from its first flagship in subject and, where the family allows, in language and
layout, and (b) one design piece (a post, card, banner, invitation or announcement) that plays
as an animated post or an MP4 or GIF: an intro of about 2.5 to 4 s, then stillness, with at
most one loop. Choreographed page by page with the built signatures of 9.17 and the
transition options of 9.12 and 9.20: the family's signature leads on several elements of a
page, each page has one hero moment, neighbouring pages differ in transition and rhythm,
decks take click steps where a presenter talks (three at most, never on titles or pictures),
and plain `rise` and `fade` stay under about 35 % of a page's entrances. Marked hand-made as
in 9.16 (no `motion.version`; `motion` keeps `family` and a `palette` of the effects used).
Layout, text and pictures are untouched. A page reached by `morph` gives the shared picture no
entrance of its own (the morph is its entrance).

| Family             | Deck                                                              | Design piece                                                           |
| ------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| relief-print       | `presentation-produce-ticket-proposal-g8533` (ja)                 | `card-local1000-matcha-cafe-loyalty-g20156`                            |
| intaglio           | `presentation-crete-festival-specimens-g4068` (el)                | `social-post-local1000-tattoo-studio-flash-day-g20907`                 |
| screen-print       | `presentation-luanda-cooperative-play-g10040` (pt)                | `announcement-local1000-family-storytime-festival-g20094` (th)         |
| newsprint-xerox    | `presentation-dakar-neighbourhood-walk-zine-g4131` (fr)           | `social-post-seoul-savings-cutout-ridge-g3384` (ko)                    |
| ephemera           | `presentation-orchard-day-route-g6145` (it)                       | `announcement-local1000-grand-opening-risograph-two-g20577`            |
| paper-layers       | `presentation-seoul-night-listening-receipts-g4060` (ko)          | `social-post-moran-tidal-arrival-g13356` (ko)                          |
| fold-cut           | `presentation-jakarta-paper-window-lab-g4143` (id)                | `social-post-casa-mezcal-festival-cut-g7401` (es)                      |
| collage-scrapbook  | `presentation-napoli-listening-tickets-g8446` (it)                | `social-post-akiba-paper-reserve-g13345`                               |
| stitch-textile     | `presentation-bagh-learning-weave-g9014` (hi)                     | `social-post-pemberton-golden-rally-g5373`                             |
| weave-knit         | `presentation-awana-woven-record-g3048` (es)                      | `social-post-bongo-woven-rhythm-g13364` (sw)                           |
| dye-cloth          | none (its only other deck has placeholder pictures)               | `social-post-teranga-wax-departure-g5134` (fr)                         |
| tile-glass-ceramic | `presentation-kanazawa-craft-weekend-g6341` (ja)                  | `social-post-gilded-age-glaze-g13054` (zh)                             |
| toy-clay           | `presentation-berlin-room-play-g12561` (de)                       | `card-frequency-focus-workbook-g5110`                                  |
| puppet-stage       | `presentation-local1000-touch-science-museum-astra40-g20192` (zh) | `social-post-xinghe-magpie-sleeve-g5385` (zh-TW)                       |
| geometric-ornament | none (the family has no deck)                                     | `invitation-local1000-meena-aravind-tamil-wedding-astra40-g20845` (ta) |
| folk-painting      | `presentation-crete-teaching-tile-portfolio-g6541` (el)           | `banner-local1000-petrykivka-folk-art-fb-cover-g20267`                 |
| architecture       | none (the family has one deck, its flagship)                      | `social-post-taipei-grille-parcel-g11290` (zh-TW)                      |
| swiss              | `presentation-guangzhou-play-workshop-g8594` (zh)                 | `announcement-berlin-cloud-native-specimens-g11095`                    |
| constructivist     | none (its only deck is already hand-made)                         | `invitation-primary-forms-gallery-map-g11107`                          |

wood-metal-craft and illuminated are skipped: each has one deck (its flagship) and no design
piece. Ideas worth reusing: a printed card pulled from the block (`pull-print`) then its
label stamped; a floor plan drawn as a walk, each station's frame first and the corridor run
on to it after, so no line crosses an empty box; times that flip like a departure board;
three colour passes on an offset title, the key impression stamped last with a page `shake`;
a 52-cell grid rippling along its diagonals; a picture morphing into the next page's panel;
folded strips unfolding to a bar's length while its figure counts.

Found while making them (left for the engine):

- `parts-reveal` does nothing part by part on a picture whose source is an `.svg` asset: the
  player splits only inline SVG, and pictures are not inlined in the show, so the whole
  picture fades (stood in for by `blueprint-build` and a 15° `diagonal-wipe`).
- `spotlight` with its default `reveal` easing is about 80 % open by 350 ms on a wide picture,
  so the pool hardly reads; `glide` makes it read.
- `pattern-grow` on a lone raster picture opens a star from the centre, so art with an empty
  centre (kolam corners) shows nothing for the first half.
- A vertical `grid-slide` of a full-bleed field shows a sliver of page background at the edge
  it leaves while it moves.
- `ink-roll`'s first pass inks 45 % of the pixels behind the edge, so on a light picture with
  the `reveal` easing the roll reads as finished at a third of its run (`linear` helps).
- `scan` is still unbuilt (9.20), so newsprint-xerox pictures take `row-build` (the copier's
  rows) or `halftone-develop`; `stamp` has no `shake` parameter (a second effect, `shake`
  with `page`, jolts the page).

The review page is `flagship-review/r2-b.html` (before and after strips, and each template
playing as its HTML export).

Acceptance (`flagship-motion-crafts.test.ts`, block `ROUND2_B`): `<family>: <id> is
hand-made, so auto-animate skips it` for each row.
