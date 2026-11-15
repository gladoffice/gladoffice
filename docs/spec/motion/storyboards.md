<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: ten storyboards

Part of [motion.md](../motion.md).

## 8. Ten storyboards

Acceptance examples: auto-animate v2 must produce these (times within ±10 %, the same
effects and order), and the five review frames of each page must look as described. Times
are ms from the page's start (after its transition); "click n" is the n-th click step.
Element names are the templates' roles and texts. Two storyboards use planned templates;
their fixtures are described so the tests can build them now.

As tested (7.10, `packages/templates/src/auto-animate-v2.test.ts`, golden plans planned
as if every effect existed): each storyboard's family, palette, transitions, hero
effects, order and times where 7.10 builds them. The tests force the gate for 8.5 and
8.9 (their templates' hashes fall outside it). Not yet produced, so not asserted:
sweep-follow captions, synced bars, the 8.4 detail picture's `popup-slam` (it takes `P`),
8.8's paw-trail `parts-reveal` and tape, and 8.9's fan, ellipses and triangles (7.10,
Not yet). In 8.4 the WordArt bounce is the kitsch family's `T`; in 8.5 `fold-up` is the
paper family's app signature (`appS`).

### 8.1 Woodcut export deck: `presentation-local1000-ethiopian-coffee-ceremony-buna-export-g20368`

Presentation · `woodcut` (relief-print) · look `printmaking` · 7 pages. Palette: `S`
`ink-roll`, `T` `text-rise`, `P` `ink-roll` one pass (smaller pictures), `X` `press`,
`X2` `push`. No loops. Footer bands and page numbers never move.

| Page       | ms                    | Element                                                 | Effect                                                                                                                                            |
| ---------- | --------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| p1 title   | 0                     | Woodcut picture, right half (1090×1080)                 | `ink-roll` from the left, 2 passes, 1800 (speckled at 1100, solid at 1800)                                                                        |
|            | 600                   | Eyebrow "SELAM BUNA · …"                                | `rise` 500                                                                                                                                        |
|            | 800                   | Title "The Buna / Ceremony"                             | `text-rise` by line, 2 lines 90 apart, 900                                                                                                        |
|            | 1500                  | Subtitle                                                | `rise` 600                                                                                                                                        |
|            | 1800                  | Small picture frame (317×256)                           | `ink-roll` 1 pass, 800 (ends 2600)                                                                                                                |
| → p2       | transition            |                                                         | `press` 1000 (the cover lifts off like a pulled print)                                                                                            |
| p2 stats   | 0                     | Picture, right (880×1080)                               | `ink-roll` from the right (the deck alternates sides), 1400                                                                                       |
|            | 400                   | Eyebrow "01 · THE ORIGIN"                               | `rise` 500                                                                                                                                        |
|            | 550                   | Stat "2,200" (the hero figure, 1180×235)                | `count-up` 1600, `settle`; "METRES · FARM ELEVATION" `rise` +300                                                                                  |
|            | 1100                  | Title "Where Coffee / Was Born"                         | `text-rise` 800                                                                                                                                   |
|            | 1400                  | Body                                                    | `rise` 560                                                                                                                                        |
|            | click 1               | Card with "8+" and "3" and their labels (one card unit) | card `rise` 400; figures `count-up` 1000, 150 apart; labels +300                                                                                  |
|            | click 1 +600          | Strip picture (616×192) and caption bar                 | `ink-roll` 900; caption by `sweep-follow`                                                                                                         |
| → p3       |                       |                                                         | `press`                                                                                                                                           |
| p3 picture | 0                     | Picture, left (820×1080)                                | `ink-roll` 2 passes, 1800 (`scene`: a picture page)                                                                                               |
|            | 700                   | Eyebrow, title, body                                    | `rise` 500, `text-rise` 800 (+150), `rise` 560 (+250)                                                                                             |
|            | 1600                  | Small picture (583×211), caption                        | `ink-roll` 900; caption `sweep-follow`                                                                                                            |
| → p4       |                       |                                                         | `push` (`X2`: the offer section)                                                                                                                  |
| p4 content | 0                     | Picture, right (678×972, SVG)                           | `ink-roll` 1400                                                                                                                                   |
|            | 300                   | Eyebrow, title                                          | `rise`, `text-rise` +150                                                                                                                          |
|            | 1000                  | Three products (heading + label pairs)                  | not data groups, so no clicks: they `rise` 120 apart with the page (ends 1900)                                                                    |
| → p5       |                       |                                                         | `press`                                                                                                                                           |
| p5 picture | 0                     | Picture (1244×1080)                                     | `ink-roll` 1800                                                                                                                                   |
|            | 900                   | Inner picture (955×557), caption bar                    | `ink-roll` 1 pass 900, caption `sweep-follow`                                                                                                     |
|            | 1200                  | Title "Shipment-ready / micro-lots…"                    | `text-rise` 800 (ends 2000)                                                                                                                       |
| → p6       |                       |                                                         | `press`                                                                                                                                           |
| p6 stats   | 200                   | Process strip (SVG, 1730×346)                           | `ink-roll` left to right 1600                                                                                                                     |
|            | ≈390, 790, 1190, 1590 | Labels "Grower cooperatives" … "Sample dispatch"        | `rise` 320 each as the roller passes its centre (`sweep-follow`)                                                                                  |
|            | 1900                  | Title "Green coffee in 60 kg GrainPro bags…"            | `text-rise` 800                                                                                                                                   |
|            | click 1               | Six stats in one band                                   | `grid-ripple` left to right 100 apart; each `count-up` 1000 ("84+", "3", "100%", "300+", "40+"; "48 h" is a duration and counts too); labels +300 |
| → p7       |                       |                                                         | `push` (`X2`, closing)                                                                                                                            |
| p7 closing | 0                     | Picture, right (920×1080)                               | `ink-roll` 1400                                                                                                                                   |
|            | 400                   | Eyebrow, title "Let's Share / a Cup"                    | `rise`, `text-rise` 900 (+150)                                                                                                                    |
|            | 1300                  | Body, then label and contacts                           | `rise` 100 apart (ends 2300)                                                                                                                      |
|            | 1600                  | Small picture, caption bar                              | `ink-roll` 800, `sweep-follow`                                                                                                                    |
|            | 2200                  | Word "buna" (label, top right, 582×150)                 | `stamp` 400 (the deck's one stamp: a hand-cut word)                                                                                               |

PowerPoint: every `ink-roll` exports as `wipe` from its side, `press` as Peel Off (wipe
fallback); count-ups as fades (notice).

### 8.2 Route deck: `presentation-kilimanjaro-charity-climb-tl022`

Presentation · `gouache-flat` (gouache), `prof-nonprofit` · look `shaped-pictures` · 7
pages. The template's uniform `fade 550` transitions are placeholders (7.8) and are
replaced. Palette: `S` `brush-reveal` matte, `T` `text-rise` by word, `P` `iris` (shaped
pictures), `X` `brush-wipe`, `X2` `parallax-push`; `R` `route-draw`. Loop: `wiggle` on the
summit flag (title, route and closing pages only).

| Page              | ms                                     | Element                                                | Effect                                                                                                                                    |
| ----------------- | -------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| cover title       | 0                                      | Mountain picture (full bleed), scrim (ground)          | Camera `push-in` 1.00 → 1.04 over the sequence + 4 s; the picture `fade` 900 from black (first page)                                      |
|                   | 400                                    | Title "Climb for / Clean Water"                        | `text-rise` by word, 4 words 60 apart, 900                                                                                                |
|                   | 1200                                   | Body "Twelve volunteers…"                              | `rise` 600                                                                                                                                |
|                   | 1450, 1600                             | Date, brand                                            | `rise` 400, `fade` 400 (ends 2000)                                                                                                        |
| → why             |                                        |                                                        | `parallax-push` 1000 (the mountain far, the scrim with it)                                                                                |
| why two-content   | 0                                      | Water picture (730×730)                                | `brush-reveal` matte, 3 strokes, 1200                                                                                                     |
|                   | 300                                    | Title, body                                            | `text-rise` 800; `rise` +250                                                                                                              |
|                   | 900                                    | "40" and "village taps planned" (one stat group)       | `count-up` 1200, label +300                                                                                                               |
|                   | 1600                                   | Body below                                             | `rise` (ends 2200)                                                                                                                        |
| → ascent          |                                        |                                                        | `brush-wipe` 900                                                                                                                          |
| ascent timeline   | 0                                      | Mountain picture                                       | still (seen before; camera `drift` up 1 % so the climb feels upward)                                                                      |
|                   | 0                                      | Title card and its title, date                         | card `rise` 400, title `text-rise` +100, date +250                                                                                        |
|                   | 500                                    | Route ("climbing-route", a path)                       | `route-draw` 2600, follower: a 16 px accent dot riding the head                                                                           |
|                   | 500, 950, 1440, 1740, 2360, 2710, 3100 | Nodes 1–7 (circle + number)                            | `squash-pop` (`spring-gentle`) as the head passes each; heading and altitude `rise` 320 +100 (`sync`)                                     |
|                   | 3100                                   | Summit flag ("summit-flag", ornament line)             | `draw-on` 500, then `wiggle` loop (±3°, 2 s)                                                                                              |
| → team            |                                        |                                                        | `parallax-push`                                                                                                                           |
| team              | 0                                      | Title, body                                            | `text-rise` 700, `rise` +200                                                                                                              |
|                   | 500                                    | 12 portraits in 2 rows                                 | rows, not cells (12 people, 4.10): row 1 at 500, row 2 at 600; each portrait `iris` 500, 40 apart within its row; names +150 (ends ≈1650) |
| → goal            |                                        |                                                        | `brush-wipe`                                                                                                                              |
| goal stats        | 0                                      | Title "£24,000 makes it happen."                       | `text-rise` 800                                                                                                                           |
|                   | 250                                    | Date                                                   | `rise`                                                                                                                                    |
|                   | 500                                    | "£9,600" + "raised so far"; progress bar (chart shape) | `count-up` 1600 and the bar `progress-fill` 1600 `sync`ed; label +300                                                                     |
|                   | 700–1500                               | "£0", "£12,000", "£24,000" and the midpoint tick       | `fade` as the bar's edge passes them (`sweep-follow`); "£24,000" waits for the end                                                        |
|                   | 2100                                   | Body "£14,400 to go…"                                  | `rise`                                                                                                                                    |
| → donations       |                                        |                                                        | `brush-wipe`                                                                                                                              |
| donations content | 0                                      | Title, body                                            | `text-rise`, `rise`                                                                                                                       |
|                   | click 1, 2, 3                          | £25, £60, £400 tiers (price, heading, body, rule)      | price `count-up` 900, heading `rise` +200, body +100, rule `draw-on` 500 +100                                                             |
|                   | with click 3 +900                      | "The full £24,000 plan" heading and body               | `rise` (they belong to the last group by position)                                                                                        |
| → close           |                                        |                                                        | `parallax-push` (`X2`, closing)                                                                                                           |
| close             | 0                                      | Water picture (550×550)                                | `brush-reveal` 1200                                                                                                                       |
|                   | 300                                    | Title "Help turn the taps on."                         | `text-rise` by word 900                                                                                                                   |
|                   | 900                                    | Body                                                   | `rise`                                                                                                                                    |
|                   | 1300                                   | CTA "wellspringcollective.org/give"                    | `scale-in` `overshoot`, then `underline-draw` hand +300                                                                                   |
|                   | 1800–2100                              | Date, contact, brand                                   | `rise` 100 apart                                                                                                                          |

### 8.3 Risograph website: `website-aangan-print-fair-g12150`

Website · `risograph` (screen-print) · look `long-scroll` · 3 pages, Hindi. Passes the
gate (full web motion). Palette: `S` `plate-register` (pink and teal plates from the
palette), `T` `text-rise` by word (Devanagari never splits by grapheme), `P` `iris` (the
circle-framed detail picture), `X` none (site pages navigate), hover: plates misregister.

| When                       | Element                                    | Effect                                                                                                                                                                                           |
| -------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| load 0                     | Nav (brand, three links, active underline) | `fade` 200; links `hover-underline`                                                                                                                                                              |
| load 0                     | Hero picture (1440×790)                    | `plate-register` 1100, 2 plates offset 18 and 22 px, multiplied; `scroll-parallax` depth −0.3                                                                                                    |
| load 300                   | Hero card (820×690) with its contents      | card `rise` 400; title "काग़ज़ खुला, / आँगन खिला।" `text-rise` by word 800 (+100); subtitle `rise` (+250); date `flip-board` 700 (+150); CTA button `scale-in` (+200), `hover-fill` (ends ≈1600) |
| features 1 enters (15 %)   | Heading, body                              | `text-rise` 700; `rise` +200                                                                                                                                                                     |
|                            | Circle-framed picture (310×370)            | `iris` 900 with a 2-plate `plate-register` inside it; `scroll-parallax` +0.15 (it floats over the card)                                                                                          |
| features 2 enters          | Heading "मेले में क्या मिलेगा"             | `text-rise` 700                                                                                                                                                                                  |
|                            | Three cards (collection)                   | `grid-ripple` 100 apart, each `rise` 560; hover: `hover-lift` and the card's colour plate slips 3 px (`micro`)                                                                                   |
| cta enters                 | Heading, body, button, caption             | `text-rise`, `rise` +200, `scale-in` +200, caption `fade` +200                                                                                                                                   |
| footer                     | —                                          | never animates                                                                                                                                                                                   |
| "कार्यक्रम" page, features | Three time rows (14:00, 15:00, 16:00)      | `pin-scrub` is not used (no large picture); rows `rise` 120 apart; the times `flip-board` 700                                                                                                    |
| Present                    | The exported site, full screen             | scrolls, reveals, hovers, nav links switch pages; Esc leaves                                                                                                                                     |

Reduced motion: everything visible at load, hovers change colour only.

### 8.4 Parody website (kitsch-web): fixture `website-mexico-courtyard-nights-g10039` as `web1`

The parody templates are planned (3.12); until the first lands, the acceptance test runs on
`website-mexico-courtyard-nights-g10039` with its `styles` replaced by `["web1"]` (same
sections: nav, hero with a framed picture and a detail picture, features list, gallery,
CTA, footer). Palette: `S` `window-drag` and `popup-slam`, `T` `wordart-bounce`, `P`
`pixel-resolve`, `X` `checkerboard` for nav page changes, loops `blink`, `marquee`,
`rainbow-cycle`, `rotate-loop` (steps), `stuck-progress`; `cursor-trail` on.

| When            | Element                                           | Effect                                                                                                                                              |
| --------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| load 0          | Nav band, brand "Patio abierto"                   | nav `fade` 200; brand `glitter` loop (stops at 5 s)                                                                                                 |
| load 100        | Hero frame card + picture (the "window", 530×610) | `window-drag` from off the right edge, 900 at 8 fps along a wobbly path, 3 fading trail copies                                                      |
| load 300        | Title "La noche / cabe en un patio."              | `wordart-bounce` 1200 then a slow wave and `rainbow-cycle`, stopping at 5 s                                                                         |
| load 1000       | Detail picture (270×240), overlapping the window  | `popup-slam` (3 frames, shakes twice) — the "pop-up"; then `rotate-loop` in `steps(8)`, 2 s a turn, as an "under construction" badge (stops at 5 s) |
| load 1300       | Body                                              | `typewriter` 28 cps with a block caret                                                                                                              |
| load 1500       | CTA pill "Ver el programa"                        | `scale-in` on threes; `blink` 3 times (1 Hz) then steady; hover: the text blinks, the fill inverts                                                  |
| load 1600       | Caption "Un festival pequeño…" (a full-width row) | `marquee` 60 px/s inside its box, pauses on hover; the page's pause toggle appears                                                                  |
| features enters | Heading                                           | `wordart-bounce` without the loop (one per page)                                                                                                    |
|                 | Three items, each with a rule (1280×2)            | each rule `stuck-progress` (choppy jumps to 99 %, holds 1.6 s, 100 %), items 300 apart; heading and body of each item `typewriter` after its bar    |
| gallery enters  | Picture (560×560)                                 | `pixel-resolve` 900; heading `popup-slam`                                                                                                           |
| cta enters      | Heading, body, button                             | `popup-slam` on the heading, the button `blink` 3 times                                                                                             |
| footer          | —                                                 | never animates                                                                                                                                      |
| nav click       | Page change inside the exported site              | `checkerboard` 900                                                                                                                                  |
| pointer moves   | —                                                 | `cursor-trail` (12 stars, 600 ms)                                                                                                                   |

Reduced motion: no drag, slam, bounce, blink, marquee, trail or checkerboard; the final
page, readable, with the pause toggle hidden (nothing moves).

### 8.5 Paper-layers app: `mobile-app-kenya-listening-waypoints-g8633`

Mobile app · `paper-layers` · 4 screens. Subtle level (every app since 7.13). Palette:
`S` `fold-up` (onboarding and home hero only, subtle), `T` `rise` 8 px, `P` `scale-in`;
screen transitions `shared-axis` (`container-transform` into a screen that opens on a
picture, `fade-through` between tabs, 7.12).

| Screen / ms                 | Element                                            | Effect                                                      |
| --------------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| home 0                      | Header panel (390×310) with brand, title, body     | panel still; brand and title `rise` 280, 40 apart; body +40 |
| home 80                     | Paper picture (124×137, in its card)               | `fold-up` subtle (rotateX 40° → 0, `spring-snappy`, 450)    |
| home 160                    | "3" and "session choices"                          | `count-up` 600; label +200                                  |
| home 200–360                | Three session rows (rules + heading + time + body) | rules `draw-on` 240; rows `rise` 40 apart (ends ≈600)       |
| home 480                    | Primary button "Compare sessions"                  | `scale-in` 300                                              |
| home                        | Status bar, tab bar                                | never                                                       |
| tap a row                   | → options screen                                   | `tap-press` 120, then `shared-axis` forward 300             |
| tap "Read hand-drum detail" | → detail                                           | `container-transform` from the tapped button's row, 360     |
| tab "Checklist"             | → checklist                                        | `fade-through` 300                                          |

### 8.6 Chalkboard video: `video-jeju-room-study-video-boards-g4419`

Video 1920×1080 · `chalkboard` (chalk) · 3 pages, Korean, labelled "0–4초", "4–8초",
"8–12초". Palette: `S` `chalk-write` (titles), `P` `scribble-in` chalk, `X` `eraser-wipe` 700. Times from the labels (4.18): p1 4000 − 900 (fade in from black) = 3100; p2 and p3
4000 − 700 = 3300; the last page holds +1000. The sequence must end within 45 % of the
page's time (≈1500), so it is compressed.

| Page | ms        | Element                                                                          | Effect                                                                                                |
| ---- | --------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| p1   | 0         | Picture (650×433) on the board band                                              | `scribble-in` chalk grain, 900                                                                        |
|      | 0         | Label "0–4초 \| 예시 시간"                                                       | `fade` 300                                                                                            |
|      | 250       | Title "공간 프로젝트의 / 질문부터 시작하세요"                                    | `chalk-write` by grapheme (Hangul syllable blocks), 2 lines, 900 (24 per block, compressed) with dust |
|      | 1000      | Two bodies                                                                       | `rise` 320, 120 apart                                                                                 |
|      | 1250      | Subtitle                                                                         | `fade` 300 (ends 1550)                                                                                |
| →p2  | 3100      |                                                                                  | `eraser-wipe` 700                                                                                     |
| p2   | 0–1500    | as p1; the heading on the right gets `underline-draw` chalk 400 after it appears |                                                                                                       |
| →p3  | 3300      |                                                                                  | `eraser-wipe`                                                                                         |
| p3   | 0–1500    | as p1; contact `room@example.org` `underline-draw` chalk                         |                                                                                                       |
|      | 3300–4300 | hold                                                                             |                                                                                                       |

Exported MP4: 12.0 s, the labels' timestamps match the video's clock (±1 frame).

### 8.7 Photo mobile video: `mobile-video-epure-garden-drop-g7064`

Mobile video 1080×1920 · `photo-editorial` · look `split-layout` · 1 page. Palette: `S`
`focus-in` under `ken-burns`, `T` `text-rise` by line, `L` `ken-burns`. Depth (a layered
scene, 7.14): the photo −1; the four lines of text over it +0.3; the panels (bands from
edge to edge) and the title on the top one 0.

| ms        | Element                                                   | Effect                                                                                                                                       |
| --------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 0         | Fashion photo (1080×1114, bottom half)                    | `fade` from black 900 (first page), `focus-in` 900, then `ken-burns` 1.00 → 1.08 towards the face (the picture's focus) over the page's time |
| 0         | Camera                                                    | `depth-parallax` (7.14): the photo slides 1 % under the panels, the text over it 0.3 % the other way                                         |
| 300       | Eyebrow "Atelier Neuf"                                    | `rise` 500                                                                                                                                   |
| 450       | Title "Ligne / Épure" (966×364)                           | `text-rise` by line 1000, `reveal`                                                                                                           |
| 1300      | Heading "Encore 3 jours"                                  | `flip-board` on the "3" 700 (a countdown, not a count-up: never counts from 0)                                                               |
| 1600–1960 | "Collection printemps", "Vendredi, 19 h", "@atelier.neuf" | `rise` 320, 120 apart (ends 2280)                                                                                                            |
| page time | —                                                         | sequence 2300 + reading (10 words: 2500, the minimum) = 4800, + 1000 hold at the end → MP4 5.8 s                                             |

### 8.8 Scrapbook story: `story-puppy-first-year-tl020`

Social story 1080×1920 · `scrapbook-journal` (collage-scrapbook), `photo-editorial` · 1
page; a timeline of five polaroid-like items along a paw-print trail (an SVG). Palette:
`S` `cutout-drop` + `tape` on twos, `T` `text-pop`, `P` `polaroid` develop, `R` the trail's
parts. Loop: `line-boil` on the doodles.

| ms                        | Element                                                    | Effect                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0                         | Doodles layer (SVG, full page)                             | `fade` 400, then `line-boil` loop (10 fps)                                                                                                             |
| 0                         | Title "Biscuit’s first year"                               | `text-pop` by word 600                                                                                                                                 |
| 350                       | Subtitle                                                   | `rise` 320                                                                                                                                             |
| 600                       | Paw trail (SVG, inlined: ≥ 5 similar small parts)          | `parts-reveal` as `stamp`s in path order, 90 apart: a trail walks down the page                                                                        |
| as the trail reaches each | Items 1–5 (card + photo + tape + date), 700 apart from 700 | card `cutout-drop` 500 (tilt seeded ±3°); photo `polaroid` develop 1200 inside it; tape (the parallelogram accent) `tape` slap +200; date `stamp` +200 |
| +300 after each item      | Captions "Home at last." …                                 | `rise` 320                                                                                                                                             |
| ≈4200                     | sequence ends                                              | page time 4200 + reading (31 words: 7.75 s, capped 8 s) = 12.2 s (< 15 s story limit) + 1.0 s hold                                                     |

### 8.9 Art Deco invitation: `invitation-jet-deau-leman-gala-g1977`

Invitation 1000×1400 · `art-deco` · looks `geometric`, `frame-layout`. A symmetric
composition: two concentric circles, a fan of 13 rays, five nested ellipses, 5 + 5
vertical rules, triple horizontal rules, a row of nine small triangles. Palette: `S`
`fan-reveal`, `T` `track-in`, gold `sheen` once. Intro budget 2.5 s.

| ms        | Element                                          | Effect                                                                                                        |
| --------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 0         | Large circle (720), then small circle (500) +150 | `iris` from their centres 900 (a sunrise)                                                                     |
| 100       | Vertical rules, left and right sets              | `draw-on` top to bottom 600, mirrored pairs from the outside in, 50 apart                                     |
| 200       | Triple horizontal rules (top and middle)         | `draw-on` from the centre outwards (split), 500                                                               |
| 400       | Fan of 13 triangles                              | `fan-reveal`: the centre ray first, then 6 mirrored pairs 70 apart, each grows from its base 500 (ends ≈1320) |
| 600       | Five nested ellipses                             | `draw-on` from the innermost outwards, 80 apart, 500                                                          |
| 900       | Nine small triangles                             | `scale-in` from the centre outwards, mirrored, 40 apart                                                       |
| 1100      | Label "FONDATION RIVES D’ARGENT"                 | `track-in` 900                                                                                                |
| 1300      | Title "LE SOUFFLE / DU LÉMAN"                    | `text-rise` by line 800; at 2100 a gold `sheen` 900 across it                                                 |
| 1600–2000 | Subtitle, date, location, details, purpose line  | `rise` 320, 80 apart                                                                                          |
| 2100      | RSVP panel (rounded card) and its text           | `fade` 400 (ends 2500)                                                                                        |

GIF and MP4 export: 3.0 s with a 0.5 s hold.

### 8.10 Meme tier list post (planned template): fixture `social-post-tier-list` (test-built)

Social post 1080×1350 · `meme` (sub-style image macro and round-face stickers) · format
tier list. The fixture: a title text ("Office snacks, ranked") at the top; five rows, each
a group with role `item` holding a label shape with text S, A, B, C, D and a band; eight
cut-out pictures (stickers) placed in the rows (2 in S, 2 in A, 1 in B, 1 in C, 2 in D);
a caption text at the bottom ("fight me"). Palette: `S` `tier-drop`, `T` `caption-slam`,
loops `wiggle`.

| ms   | Element                                  | Effect                                                               |
| ---- | ---------------------------------------- | -------------------------------------------------------------------- |
| 0    | Title                                    | `caption-slam` (140 % → 100 % in 120 ms) with a 4-frame page `shake` |
| 300  | Row labels S, A, B, C, D and their bands | `block-slam` from the left, 80 apart                                 |
| 800  | Stickers, best row first                 | `tier-drop` 140 apart, each lands with a squash on twos (ends ≈2000) |
| 1900 | The last D sticker                       | lands with a page `shake` and then `wiggle` loop (the joke)          |
| 2200 | Caption "fight me"                       | `caption-slam`, no shake (one shake per beat)                        |
| 2500 | —                                        | still, except the wiggle; MP4 and GIF 4.0 s                          |
