<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: build order, motion policy, hovers and later fixes

Part of [motion.md](../motion.md).

### 9.27 Motion policy (2026-10-22)

Owner request: the author chooses how the document treats motion for the people who
watch it. First asked for websites and apps; extended the same day to every kind that
can animate (decks, designs such as posts, cards, invitations and banners, videos and
stories), with one document-level field and one place in the editor. Four choices (the
fourth, hover only, owner request 2026-11-03):

| Policy       | Label in the editor                | Level (1.5)     | What the viewer gets                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------ | ---------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `never`      | No animation                       | off             | every page in its final state: no entrances, transitions, camera, loops or marquees, no reveal or scroll effects (scrub, pins, sticking, sideways scroll, parallax, page colour, values), no shader background (the designed gradient shows), no lens, hover motion or cursor trail (links and buttons keep a still hover and focus state, 1.5); in-page links jump; an app screen arrives at once; no pause toggle. A deck's click builds still appear on their clicks, at once (1.5, Off)           |
| `hover-only` | No animation, keep hover effects   | off, hover full | as `never` (no entrances, transitions, camera, loops, pins, reveal or scroll effects; in-page links jump; an app screen arrives at once; no pause toggle), but every hover and press effect plays as the template designed it: the element's own hover animations (lift, tilt, zoom, fills) and the moving default hovers (a card lifts, 1.5). A viewer whose system asks for reduced motion gets `never`'s still feedback instead. Decks, the show and PowerPoint have no hover: there it is `never` |
| `system`     | When the viewer's system allows it | full or reduced | today's rule (1.5): `prefers-reduced-motion: reduce` plays the reduced level, else full motion (in the editor's shows, the app's own Motion setting first). The default                                                                                                                                                                                                                                                                                                                               |
| `always`     | Always animate                     | full            | full motion whatever the viewer's system or Motion setting asks                                                                                                                                                                                                                                                                                                                                                                                                                                       |

- **Flash safety and the pause toggle stay.** The three-flashes-a-second limit (1.5, WCAG
  2.3.1) is a property of every effect at every level (`flicker`, blink and the
  livestream flash are generated within it, and the test of every seed's luminance curve
  covers them), so `always` never passes it. An exported page or deck with continuous
  motion keeps its pause toggle under `always` (WCAG 2.2.2); under `never` nothing loops,
  so there is none.
- **A compare still drags** under every policy: the viewer moves it; it does not play by
  itself (9.13).
- **Hover only** (owner request 2026-11-03): for a site whose author wants it still but
  alive under the pointer. Acceptance: `hover only is off as never, and its page keeps the
hover group` (`animation/reduce.test.ts`), `hover only: an exported site shows everything
at once and binds its hover effects` (`export/html/runtime.test.ts`), `hover only: a card
lifts on hover, and brightens when the viewer asks for less motion`
  (`export/html/semantic.test.ts`); E2E (`e2e/web/flow-export.spec.ts`, Chromium): `with
no animation but hover effects the shop shows at once and a card plays its own hover`.

**Model.** `DocMotion.policy?: MotionPolicy` (`'never' | 'hover-only' | 'system' | 'always'`,
1.9). Absent is `system`: every existing file reads so and saves unchanged, and choosing
"When the viewer's system allows it" removes the field. The `.glad` parser keeps one of the
four values and drops any other (the rest of `motion` stays); the template validator
reports one.

**Where it applies.**

| Player                                                                | Under the policy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML export: websites, apps, designs (`pageHtml`), decks (`deckHtml`) | the level is baked into the page as the one variable the runtime reads, `MOTION` (`motionLevelSource(policy)`, `export/html/shells.ts`): `'off'` for `never` and `hover-only`, `'full'` for `always`, the `matchMedia('(prefers-reduced-motion: reduce)')` test only for `system`. A `never` page or deck carries its off timeline and leaves out what that does not use: the scroll module, the pieces with the shader and the lens, the trail and the reveal plan. A `hover-only` page carries the same off timeline with its `hover` group kept, and `HOVER` (`hoverLevelSource(policy)`): true unless the viewer asks for reduced motion, when the runtime puts the hover group back over the off level; a `hover-only` deck is a `never` deck |
| Website and app Present                                               | the export, so the same: Present shows what visitors get, also `always` on a machine that asks for reduced motion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| The show (`PresentMode`): decks, designs, videos, stories             | `policyMotionLevel(policy)` (`animation/reduce.ts`): `off` for `never` and `hover-only`, `full` for `always`, `motionLevel()` (the app's Motion setting, else the system) for `system`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| PowerPoint (export and save)                                          | `never` and `hover-only` write PowerPoint's own "Show without animation" (`presProps.xml`, `p:showPr showAnimation="0"`); `system` and `always` leave it out, as PowerPoint has no way to follow the viewer's setting. The slides keep their animations and transitions, so the choice can be undone in PowerPoint; opening a file with `showAnimation="0"` reads as `never`                                                                                                                                                                                                                                                                                                                                                                       |
| Video and animated GIF export                                         | full motion under every policy (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The Animate panel's previews, the picker's previews and thumbnails    | the editor user's own level (`motionLevel()`): they are authoring tools that show the effect being chosen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**Video and GIF keep their motion under `never`** (decision 2026-10-22). The policy
answers the viewer's setting, which a live player can read and a video file cannot: a
video plays the same frames for everyone, and an author who exports a video exports the
motion. A still video would be a slide show of final states with hard cuts, which the
PDF and PNG exports already give. The export dialog says nothing new.

**Budget** (1.8). The measured runtime (player, reduction, hooks, pieces, material,
segments, scroll) is unchanged at 14,244 bytes gzip of 14,336: the policy is one literal
in the page, and a `never` page is smaller.

**Editor.** The Animate panel's page view (nothing selected) ends with "Animation for
viewers" in every category but print (a print document shows its note; "Show effects
anyway" offers it): the four choices as radio buttons, each with one line saying what it
does; a choice is one undo step. Labels are English keys with English placeholders in the
other dictionaries until they are translated (TODO.md).

**Audit** (2026-10-22): where the level is checked, so that every template and every
export decides by `prefers-reduced-motion` unless the policy says otherwise. Templates
carry no script or motion CSS of their own; they play through these players.

| Player                                                    | How it checks                                                                                                                                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML export, page runtime (sites, apps, designs)          | `MOTION` → `reduceTimeline`; the scroll reveal runs at full only (reduced and off show everything); in-page links scroll smoothly at full only; an app screen's arrival fades at reduced |
| HTML export, deck runtime                                 | `MOTION` → `reduceTimeline`; transitions fade at reduced, none at off                                                                                                                    |
| Scroll module, hooks (parallax, hover, tilt, lens), trail | the reduced timeline: its `scroll`, `hover`, `scrub`, `pins`, `loops` and `camera` groups are gone at reduced and off, so they bind nothing                                              |
| Pieces, shader, lens, masks, segments, overlays           | the reduced timeline: each step's `gl`, `lens`, `seg`, `mask`, `ov`, `sty`, `pieces` and `parts` are gone at reduced and off                                                             |
| Drag                                                      | binds the compare at every level (the viewer's own input)                                                                                                                                |
| Pause toggle                                              | shown only while loops remain                                                                                                                                                            |
| Website and app Present                                   | the export                                                                                                                                                                               |
| The show, Animate previews, transition thumbnails         | `motionLevel()` (the show through the policy)                                                                                                                                            |
| Video and GIF export                                      | full motion by spec (the timeline is not reduced)                                                                                                                                        |

Gaps found and fixed: at the off level an app screen reached through a link with a
transition still played the reduced fade, and an exported deck's transition faded; both
now arrive at once. Neither level was reachable from an export before the policy.

Acceptance (`export/gladoffice-file.test.ts`, templates `motion-validate.test.ts`,
`animation/reduce.test.ts`, `export/html/runtime.test.ts`, `export/html/present.test.ts`,
`components/panels/AnimatePanel.test.ts`, pptx-artboard `motion.test.ts`): `a file without a motion policy reads as system and
saves without one`, `the parser keeps a valid motion policy and drops another`, `the
validator reports a wrong motion policy`, `never is off, always is full, system follows
prefers-reduced-motion`, `the policy's level keeps or drops scroll, shader and lens
steps`, `never: an exported site shows everything at once, with no loops, scroll effects
or smooth scrolling`, `never: an exported page carries no scroll, shader or lens module`,
`system: an exported site follows prefers-reduced-motion`, `always: an exported site plays
loops, reveals and scroll effects although the visitor asks for reduced motion`, `always
keeps the pause toggle`, `never: an app screen arrives without a transition`, `an exported
deck plays by its motion policy`, `Present shows a website under its motion policy`,
`designs and decks export under their motion policy`, `the show plays by the motion
policy`, `never writes PowerPoint's Show without animation, and reads back`, `the Animate
panel sets the motion policy as one undo step`, `every kind that animates offers the
motion policy`. E2E (`e2e/web/motion-policy.spec.ts`): `Present shows a website under its
motion policy`, `the show plays by the motion policy`, `the Animate panel sets the motion
policy as one undo step`, `every kind that animates offers the motion policy`.

### 9.28 Engine fixes from the round-2 (C) flagships (2026-10-22)

The engine findings of 9.25. Where 1.4, 2.x or 9.9 differs, this section is what is built.

**Character strips draw in the text's colour.** The strip of characters `flip-board`,
`odometer` and `decode` roll over a grapheme sets `-webkit-text-fill-color` as well as
`color` to the text's colour; it used to inherit the grapheme's see-through fill, so the
text was blank until it locked. The strips are the only runtime piece that hides its own
text this way (the sheen's copy is see-through on purpose, 9.20; the axis lens's spans and
the typewriter's caret keep the text's own fill).

**Loops and the camera's clip play under an element's own effects.** The browser stacks
an element's animations by when they were made, the last on top, and a loop waits on its
first frame until it starts, so a `ken-burns`, `infinite-zoom` or `mesh-drift` loop or the
page camera's frame cover (5.1) replaced the clip of an `iris`, `wipe` or `diagonal-wipe`
entrance on the same picture, which showed whole at once. Now:

- a loop plays under the element's other effects (`Step.under`): the player makes the
  loops' animations before the automatic sequence's, so an entrance or an emphasis replaces
  whatever it shares with a loop while it runs, and the loop takes over when it ends;
- the camera's frame cover on a picture that an effect of its own clips is a step of its
  own, under that effect (only the clip; the camera's move and scale still add on top), so
  the entrance's clip wins until the entrance ends and the cover's takes over from there;
  during the entrance the picture is not clipped to its frame, which its own clip mostly
  hides;
- a clip is one CSS property whatever its shape: in the sampler a later inset, circle or
  polygon replaces any earlier one, as the browser does.

Click steps were already made later than the loops and the camera, so they won already.
The rule is the engine's; auto-animate keeps planning these pairings (a picture that opens
with an iris and then drifts is a good pairing).

**Easings.** `steps(n)` (n from 1 to 99) and `flicker` are ids an element's `easing` may
name (`isEasingId`; the file reader and the template validator accept them). `flicker`
drops the effect's own eased progress to a quarter for 4 % of the run, at most 3 times a
second (`floor(2.25 × duration / 1 s)` dips, at most 3), each at a seeded place in its
own share of 10–85 % of the run; it plays as keyframes sampled at 60 fps.

**Effects.**

- `scale-in` takes `rotate` (−15° to 15°, the Animate panel's _Turn_): it turns from that
  angle as it grows.
- `halftone-develop` defaults to `linear`, so its dots read (9.19's flagships passed it).
- `pendulum` takes `fade` (the Animate panel's _Fade_): as an entrance it fades in over
  its first 400 ms instead of appearing at its full angle.
- `ink-bleed` defaults to `ease-out` (31 % covered at a fifth of its run, 68 % at half)
  instead of `ink` (74 % at a fifth), so the spread reads.
- `tape`'s default colour is a kraft tone, `#c9b07a` at 60 %, that shows on cream paper as
  on white (the old `#efe3c2` vanished on cream).

**The round-2 designers' second list.**

- `spotlight` defaults to `glide` (`reveal` had it 80 % open by 350 ms).
- `ink-roll` defaults to `linear`, a roller at an even pace (`reveal` looked finished at a
  third of the run on light pictures).
- `stamp` takes `shake` (the Animate panel's _Shake the page_): the page jolts 6 page px
  down as the stamp lands and springs back, on the stamp's own clock (`shake` keyframes,
  as `quake` with `page`).
- **A picture that arrives by `morph` has no entrance of its own.** On a page reached by
  `morph`, a picture the two pages share is already there: the morph moves it from its
  place on the page before, and that is its entrance. Its own entrance effect is skipped by
  design (the morph tween covers it, so it never shows); give such a picture an emphasis
  or a loop instead, or none. Its other elements' entrances play as usual.
- Left open, not quick: `parts-reveal` on a picture whose source is an `.svg` file (only
  inline SVG splits; the file would have to be inlined); `pattern-grow` on a single raster
  picture opens from the box's centre, so art with an empty centre shows nothing for half
  the run (start from the content's alpha centroid, or a ring); a vertical `grid-slide` on
  a full-bleed field briefly shows a sliver of the page's background; the copier `scan`
  is not built.

**Runtime.** The base runtime with every piece and the scroll module is 14,299 bytes gzip
(14,244 before), under the 14,336 budget.

**Templates affected** (counted on `packages/templates/templates`, 2026-10-22): 82 play
`flip-board`, `odometer` or `decode`; 20 pair a clip entrance with a loop (13: `ken-burns`
or `mesh-drift`) or with the camera's frame cover (7), 14 of them planned by auto-animate;
70 play `ink-bleed` and 44 `tape` with the default; 6 play `pendulum` as an entrance; 1
plays `halftone-develop` with its default easing and 1 `scale-in` with `rotate`.

Acceptance (`animation/engine-fixes.test.ts`, `animation/engine-fixes-dom.test.ts`):
`<effect>: the strips draw their characters in the text's colour while they play` for
`flip-board`, `odometer` and `decode`, `an entrance's clip wins over a loop's until it
ends, then the loop's takes over`, `an entrance's clip wins over the camera's frame cover
until it ends`, `the camera's clip plays under the element's effects; its move still adds
on top`, `loops play under the other effects of their element`, `the entrance's clip is
stacked over the loop's and the camera's; the camera's move over all`, `scale-in turns
from its rotate parameter`, `steps(n) and flicker are easings an element may name`,
`flicker dips the effect a few times, never more than 3 a second`, `halftone develop is
linear by default, so its dots read`, `pendulum can fade in as it starts to swing`, `ink
bleed spreads over its run, not all at its start`, `the default tape shows on a cream
page`, `spotlight opens gently by default`, `ink roll inks at an even pace by default`,
`stamp can shake the page as it lands`.

### 9.29 Hand-made flagships, round 2 (A) (2026-10-22)

A second hand-made template for each photography, painting and drawing family of 9.16 (and
cartographic and natural-history): a second presentation, different in subject and mostly in
language and layout, and one design piece (post, invitation, card, banner or announcement)
whose intro reads as an animated post and exports to MP4 or GIF (2.5 s budget, then still but
for one loop). Choreographed as in 9.16 with the built signatures of 9.17 and the transition
options of 9.20 (`fade` through black, `wipe` and `push` directions): the family's signature
leads on several elements a page, one hero moment a page, click steps where a presenter talks,
at most 35 % plain `rise` or `fade` a page, at most two generated masks at once. Marked
hand-made (`motion` keeps only `family`); layout, text and pictures are untouched.

| Family             | Presentation                                               | Design piece                                              | Key ideas                                                                                                |
| ------------------ | ---------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| photo-editorial    | `presentation-aiguilles-stone-briefing-g9122` (fr)         | `announcement-deepotsav-lamp-carton-g3222` (hi)           | Breathing refuge, titles gathered by `letters-converge`; checkpoints count in row by row; cut-off flips  |
| photo-aerial       | `presentation-bartoli-letterpress-year-g3117` (it)         | `card-graduate-woven-year-g5018`                          | `pull-out` off the type case; photos `drop` from the edge; a proof `pull-print`ed under a `press`        |
| photo-studio       | `presentation-yingchuan-qingbai-opening-g5347` (zh)        | `banner-orbit-marble-planetarium-g9008` (fr, low key)     | Strobe `light-sweep` and glints on the glaze, `shutter` between shots; a `spotlight` finds the marbles   |
| photo-cinematic    | `presentation-memory-pathways-g11007` (pt)                 | `invitation-leman-waterline-gala-g7239` (fr)              | Out of black, `blur-in` under `push-in`, candles `lamp-flicker`; `whip-pan` and `film-burn` cuts         |
| photo-film         | none (the flagship is its only deck)                       | `social-post-afterglow-way-home-g3375`                    | The night frame `film-develop`s, the caption is typed                                                    |
| photo-process      | `presentation-harbin-snowline-fieldnotes-g12207` (zh)      | `social-post-nagi-cyanotype-breath-g13350` (ja)           | Sun prints darken out of white paper; the fern develops; vintage `circle` irises                         |
| watercolour        | `presentation-shanghai-paper-harbor-learning-g4263` (zh)   | `social-post-maryam-sky-seven-g3316` (ar)                 | Washes bloom from wet points on pictures and colour fields; `ripple-ring` round the boat; `ripple` pages |
| gouache            | `presentation-crete-festival-field-guide-g8614` (el)       | `social-post-como-scooter-ribbon-g3377` (it)              | Matte strokes paint the fields, the colour shares and the portraits; samples painted on clicks           |
| oil-paint          | `presentation-prairie-shop-routines-g6405`                 | `card-fire-horse-ink-gift-g7152` (fr)                     | Impasto strokes; a blue band poured with `drip`; the seal `stamp`s last                                  |
| pastel-crayon      | `presentation-soil-takes-the-stage-g10369` (de)            | `social-post-local1000-teacher-appreciation-chalk-g20381` | Crayon `scribble-in` on pictures and cards; `squash-pop` numbers; the A+ stamped                         |
| ink-wash           | `presentation-ink-night-programme-g8094` (pt)              | `card-qixi-river-letter-g13166` (zh)                      | Ink bleeds, titles `inscribe`d, a sentence `scroll-unroll`s; petals fall on the Qixi card                |
| impressionist      | none (the flagship is its only deck)                       | `social-post-huellitas-adoption-route-fair-g7327` (es)    | The dog painted in `dab-in` dabs under a slow `ken-burns`                                                |
| classical-painting | `presentation-first-light-trail-g4019` (ko)                | `invitation-borgo-four-courses-g5254` (it)                | Dawn as a `spotlight` from the sun; `gallery` between designs; the candlelit table flickers              |
| quiet-minimal      | `presentation-tsuchi-te-clay-atlas-g9231` (ja)             | `social-post-unglazed-matinee-object-g11084`              | Stillness: each vessel `blur-in`s alone, words by grapheme and word, slow `glide` wipes, `fade` only     |
| pencil             | `presentation-porto-cat-at-the-table-g10209` (pt)          | `social-post-kaiho-night-section-g13369` (ja)             | `hatch-in` at changing angles, hand underlines; the spec sheet typed row by row, figures counting        |
| pen-line           | `presentation-barro-barrio-g10065` (es)                    | `social-post-altai-eagle-field-journal-g5383` (kk)        | The continuous-line drawings and every title `inscribe`d with a nib; the rings `line-boil`               |
| chalk              | `presentation-dot-casa-de-afeto-pet-adoption-g9373` (pt)   | `card-lupita-talavera-chalk-g9029` (es)                   | `chalk-write` titles, `scribble-in` pictures, chalk underlines, `eraser-wipe`; a rosette `pattern-grow`s |
| doodle-cartoon     | `presentation-paris-minou-minute-g10324` (fr)              | `banner-quebec-mains-en-fete-g10515` (fr)                 | `squash-pop` and `text-pop`, outlines `line-boil`, bars shoot out with `overshoot`, a `wiggle` each page |
| technical          | `presentation-munich-kleiner-takt-g10615` (de)             | `social-post-mug-making-steps-tl027`                      | `blueprint-build` products, `decode`d numbers, `grid-push`; the step cards inked along the arrows        |
| cartographic       | `presentation-barcelona-walking-letter-g8440` (es)         | `card-meridian-decade-map-g3008`                          | The walk drawn leg by leg with a follower on clicks; rails `route-draw`; ten years ring out              |
| natural-history    | `presentation-mexico-city-listening-courtyard-g12348` (es) | `invitation-naxos-olive-vow-g5266` (el)                   | Specimen plates: frames drawn, pictures `focus-in`, a `breeze`; stages appear as the line reaches them   |

photo-film and impressionist have only their flagship as a presentation, so they get a design
piece alone. Review strips, before and after, are in the round's review page.

Found while making them (left for the engine): `film-develop` has no `tone` (cyanotype's
`cyan` of 3.3), so the sun prints stand in with a `focus-in` from a white overexposure;
`spotlight` and `iris` with their default `reveal` easing have opened most of a wide picture
within 150 ms, so the light pool barely reads (`glide` makes it read); `count-up` does not take
a clock time such as `29:00` (`flip-board` does it); three material masks in one moment fall
back to wipes, so painted pages stagger their strokes.

Acceptance (`flagship-motion-crafts.test.ts`, block `ROUND2_A`): `<family>: <id> is hand-made,
so auto-animate skips it` for each row.

### 9.30 Nav-link states (2026-10-22)

Owner feedback: website topbar links underlined on hover, and the active page showed a
second line, a border below that underline and off the text's centre. The cause was in the
templates and the choreographer, not the export: each template drew its active page as a
line element of a fixed width under the left edge of the link's box (`active-nav`,
`nav-state-0`, … ; a text box is wider than its word, and translations change the word), and
the choreographer gave every nav link `hover-underline` as well, the active one included.
Two devices, one of them drawn beside the text instead of on it.

A nav link now carries one **nav state** (`navState` on the text element): one device for both
hover and the active page, drawn on the link's own runs, so it is centred on the text at any
length and in any language and never moves layout. The active page shows the device in full;
hover shows the same device lighter. `{ style, active?, color? }`: `color` is the device's
accent (the text colour when absent), `active` marks the link of the page it is on.

| Style     | Device                                    | Hover                       | Active                                      |
| --------- | ----------------------------------------- | --------------------------- | ------------------------------------------- |
| `pill`    | a soft rounded chip behind the word       | the chip at 16 %            | the chip filled; the text takes a contrast  |
| `invert`  | a hard square block (brutalist)           | a 2 px frame                | the block filled; the text takes a contrast |
| `capsule` | an outlined capsule (minimal)             | a hairline at 50 %          | a 1.5 px outline                            |
| `dot`     | a short centred dot under the word        | the dot at 50 %             | the dot                                     |
| `bar`     | a short centred bar under the word        | a half bar at 50 %, growing | the bar                                     |
| `bracket` | brackets either side of the word          | the brackets at 55 %        | the brackets; the text in the accent        |
| `slash`   | a slash before the word                   | the slash at 55 %           | the slash; the text in the accent           |
| `swash`   | a hand-drawn marker swash behind the word | a light swash drawing in    | a stronger swash                            |
| `weight`  | colour and weight                         | the accent colour           | the accent colour, bolder                   |
| `color`   | colour alone (quiet styles)               | the accent colour           | the accent colour                           |

- The device is CSS on the run spans (`navRunCss`, `text/nav-state.ts`): the canvas, Present,
  the HTML, PDF and picture exports draw the active page the same way. Boxes reach past the
  word with padding and an equal negative margin, marks under it with bottom padding, which
  inline layout ignores.
- Hover is CSS alone: the HTML export carries the nav-state rules (`NAV_CSS`, about 1 KB) only
  when a page has a nav state, outside the motion runtime and its budget. 160 ms, none under
  reduced motion; keyboard focus (`:focus-visible`) shows the hover.
- A link with a nav state takes no `hover-underline`: the choreographer skips it.
- A transparent text (the design critic's ground page) keeps its glyphs transparent: its
  state draws the device but never recolours the text (2026-11-01).
- PowerPoint draws the link at rest: the nav state is left out.
- Files: `navState` is dropped on open when its style is unknown, `active` is not a boolean
  or `color` is not a plain colour.

Every website's topbar links were moved to nav states (`packages/templates/tools/nav-states.mjs`):
the template's own active marker (a line or box under or behind the active link, on every
page) removed, the active link's underline, weight and colour reset to the others', and a
style chosen from the family (two per family, picked by the template id, so neighbouring
families differ; `AUTHORING.md`, Websites). The accent is the removed marker's colour when it
reads on the bar, else a palette colour that does, else the text colour.

A topbar that links to sections (`link.element`) has several links to one page. Each is a topbar link and takes
a nav state. On a page, the active one is the first, left to right, that leads to the page
itself and not to its footer section (a footer that every page repeats); a page whose links all lead elsewhere has none (2026-10-23).

Acceptance (`text/nav-state.test.ts`, `export/html/html.test.ts`): `a nav state draws its
active device centred on the runs and none at rest`, `a filled nav state takes a readable
text colour`, `a transparent text keeps its glyphs transparent in its nav state`, `the nav-state rules are exported only when a page uses them`, `a nav link
with a nav state takes no hover underline` (`animation/choreograph.test.ts`); templates:
`validate` rejects a website topbar link without a nav state or with a nav state and an
underline (`src/nav-state-validate.test.ts`: `every topbar link to a page or a section takes
a nav state`, `the active link is the first to its own page, not to its footer`).

### 9.31 Hovers that stay under the pointer (2026-10-22)

Owner complaint: an element whose hover moves it (a lift, a tilt, a scale) jitters. The
pointer near its edge lifts it, the element leaves the pointer, drops back, meets the pointer
again and lifts again. Two parts fix it: the engine keeps the hit area still, and the policy
keeps moving hovers rare.

**Stable hit area (engine).** Hover is detected on the element's unmoved box, and only the
drawing moves. Hovers are played by the motion hooks (`animation/hooks.ts`), which the HTML
export and website and app Present share (6.9: Present is the export); the editor's canvas
never plays a hover (the Animate panel's preview samples it, `sample.ts`), so there is
nothing to fix there. For every hover step whose keyframes move or scale the element (`x`,
`y`, `xp`, `yp`, `rotate`, `rx`, `ry`, `skew`, or `scale`, `sx`, `sy`, `squash` other than 1;
a press, `tap-press`, is a press and not a hover), the hooks put an empty, transparent
stand-in (`data-hover-hit`, `aria-hidden`) just before the element: the element's own box at
rest (its `left`, `top`, `width`, `height`, its own rotation and `z-index`), drawn under it.
The hover holds while the pointer is over the element or its stand-in and ends only when it
leaves both (`pointerleave` whose `relatedTarget` is neither), so the hover area is the union
of the box at rest and the box as moved, and it never changes under a pointer that stands
still. A tilt measures the pointer against the stand-in, which does not turn. A click on the
stand-in of a link follows the link (the stand-in shows the pointer cursor). Fine pointers
only: touch has no hover, so no stand-in. CSS cannot do this alone here: hovers are played by
the motion runtime (Web Animations on the element itself, fill both), not by `:hover`. The
stand-in is its own module (`animation/hit.ts`, `motionHit`), carried only by a page with a
hover that moves (`hitNeeded`), as the trail and drag modules are, so the base runtime stays
within its budget (1.8).

**Lift is capped.** `hover-lift` rises `distance` page px times the page unit (min(width,
height) / 1080), at most 6 px: a 1440-wide website rose 8 before. `distance` 0–6, default 6;
0 is the shadow deepening alone, a hover that does not move.

**Policy.** Moving hovers are discouraged everywhere. The default states do not move: colour,
fill (`hover-fill`), shadow (`hover-lift` with `distance` 0), outline, underline drawing in
(`hover-underline`, nav states 9.30), opacity, a picture zooming inside its clipped frame
(`hover-zoom`).

- Links, nav items and buttons never move on hover: a text or shape with a `link`, and any
  element with the role `nav` or `cta`. Nav takes its nav state (9.30), buttons a fill or a
  colour change (`hover-fill`).
- A large card may lift slightly (`hover-lift`, at most 6 px) or tilt (`hover-tilt`, at most
  4°), always with the stable hit area. A large card is a group with both sides at least
  200 px; a linked large card may lift (the card is not a text link).
- Everything else that took a lift or a tilt takes the shadow (`hover-lift`, `distance` 0);
  pictures take `hover-zoom`.
- The choreographer (`choreograph.ts`, auto-animate) follows this: a card (`item`) lifts or
  tilts only when it is large, else it takes the shadow; `cta` keeps `hover-fill` and `nav`
  `hover-underline` or its nav state.
- The semantic-code prompt (`export/semantic.ts`) asks for hover states that never move links,
  nav items or buttons.

`validate` rejects a template with a moving hover on a link, a nav item or a button, on any
element that is not a large card, a lift over 6 px or a tilt over 4°
(`hoverMotionProblems`, `scripts/validate-rules.mjs`); a saved document gets the same as
`motion` warnings. The catalogue was moved over by `packages/templates/tools/hover-policy.mjs`
(it replaces each moving hover with the fitting state above and is safe to run again).

Acceptance (`animation/hooks.test.ts`, `animation/batch1.test.ts`,
`animation/choreograph.test.ts`, `packages/templates/src/motion-validate.test.ts`): `a moving
hover is caught on the element's unmoved box`, `the hover holds while the pointer moves from
the element to its stand-in`, `a hover that does not move has no stand-in`, `the module is
exported only when a page has a hover that moves`, `a click on a
link's stand-in follows the link`, `hover-lift rises at most 6 px`, `the choreographer lifts
only large cards`, `validate rejects a moving hover on a link, a nav item or a button`,
`validate rejects a moving hover on an element that is not a large card`. E2E, in website Present
(`e2e/web/hover-lift.spec.ts`): `hover-lift rises at most 6 px`, `a moving hover is caught on
the element's unmoved box`, `the hover holds while the pointer moves from the element to its
stand-in`, `a click on a link's stand-in follows the link`, `a hover that does not move has no
stand-in`.

### 9.32 Hover fills under the text, and hovers that stay readable (2026-11-01)

The website QA scan (quality.md, Website template QA scan) found the hover fill drawn over the
letters: the fill layer (`data-motion-part="hover-fill"`, `MotionParts.svelte`) is absolutely
placed after the element's content with no `z-index`, so it painted over a text's glyphs, and
an opaque fill (548 websites) hid them. It also ignored the `opacity` that templates set.

- **Under the text.** The fill lies over the element's own surface and under its text, on the
  canvas, in Present and in every export alike (`ElementNode.svelte`). On a text, the element
  is its own stacking context (`isolation: isolate`), the text's box colour (`backgroundColor`)
  is painted by the element's box, and the fill sits at `z-index: -1` between the two. On a
  group, the fill stays over the group's shapes and pictures and every text inside the group
  is lifted over it (`z-index: 1`). On a shape or a picture (no text of their own) nothing
  changes: the fill lies over the element, under the texts placed after it.
- **`opacity`.** The fill is drawn at `color`'s own alpha times `opacity` (default 1).
- **Never less readable than at rest.** A hover never lowers a text's contrast below what it
  had at rest, nor under AA when the text met AA at rest (4.5:1; 3:1 for large text, WCAG):
  the web export checks each text a hover fill reaches (the text itself, a group's texts, the
  texts lying on a shape with the fill) in each colour scheme, with the fill over the colour
  behind the text (`hoverReadable`, `utils/scheme.ts`); a fill that fails moves towards that
  colour (sRGB mix, the least step that passes) and keeps its alpha. An opaque fill on a
  picture is all the letters lie on: it is measured alone (the rest taken as readable) and
  moves towards white or black, whichever reads with the text. A nav state's accent (9.30)
  is an ink on hover and is held to the same rule; an active link's chip is what its glyphs
  lie on in either scheme. The designed scheme's colours
  change only where they fail. A fixed colour clears AA by a margin of 0.25 (anti-aliased
  letters measure a little lower than their colour).
- **Underlines stay under the letters.** The scan's other hidden texts were `hover-underline`
  and `underline-draw` with `width` 1.5 or 2 (meant as px, drawn as 1.5–2 em: a band over the
  word). `width` is a share of the font size (0.06 em); a value above 0.3 is taken as px, and
  the stroke is never thicker than 0.15 em (`underlinePx`, `animation/parts.ts`).

Acceptance (`components/canvas/MotionParts.test.ts`, `utils/scheme.test.ts`): `a hover fill
lies under the text and over the text's box colour`, `a group's hover fill lies under its
texts`, `a hover fill takes its opacity`, `a hover fill that would lower a text's contrast
moves towards the colour behind it`, `an opaque hover fill on a picture and an active nav
chip read too`, `an underline's width above 0.3 is px and never over
0.15 em`.

### 9.33 Hover fills follow the rounded shape (2026-11-02)

The fill of 9.32 was a plain rectangle band: on a text that lies on a pill (a button: the
text's box is a strip across the pill, website-moonwater-lakeside-night-g32027 "Explore the
evening"), a square-cornered band showed inside the pill, and on a pill, a rounded rectangle
or a circle of its own the fill's square corners stood outside the shape.

- **Its own shape.** The fill (`MotionParts.svelte`, `hoverFillOutline` in
  `animation/parts.ts`) takes the element's outline: a pill rounds its ends (`border-radius:
9999px`), a rounded rectangle its corners (12 %), a circle is an ellipse (50 %), any other
  library shape or own path is a mask of its outline stretched over the box (a flipped one
  keeps the box), a picture its corner radius (`radius`, `circle`; a masked picture keeps the
  box), a group the outline of its ground (a shape that covers the group's box). A plain
  rectangle stays a rectangle.
- **A text on a button.** A text with `hover-fill` that lies on a button, the topmost shape
  drawn before it among its siblings that holds its box whole and holds no other text,
  picture or group (`fillGround`), has its fill drawn by that shape (`groundFillOf`): the
  fill covers the button and takes its outline, over the button's fill and under the text
  drawn after it, so it follows the button wherever CSS lays the page out. The fill element
  keeps `data-motion-part="hover-fill"` and says whose it is (`data-for="<text id>"`);
  the player finds a text's fill there when the text has none of its own (`player.ts`,
  `partNodes`; the runtime stays within its 14 KB, 14,334 bytes with this). A text with a
  box colour of its own (`backgroundColor`) keeps its own fill (it lies over that colour,
  9.32).
- **The slide stays.** The fill still comes in by its clip (`clip-path: inset(…)`) from the
  side the pointer entered the text by (`hooks.ts`); the outline is the box's own radius or
  mask, so the moving edge is straight and the corners stay round.

Acceptance (`components/canvas/MotionParts.test.ts`): `a hover fill follows its element's
rounded corners and pills`, `a text on a button has its hover fill drawn by the button, in its
shape`, `the text's hover plays the fill its button draws`.

### 9.34 Scroll fade on decoration only (owner decision, 2026-11-03)

`scroll-fade` (an element fades as the page scrolls past its band, 9.11) was everywhere:
1,909 uses in 540 website templates, on titles (994), pictures (534), body text (116),
buttons (66), subtitles, eyebrows, figures, labels and dates, and on groups that hold
content. A title or a product picture that fades while the reader is still on it reads as
broken (website-india-reuse-kit-community-g8103: the hero cut-out faded). Owner rule: a
scroll fade is for decoration only.

- **Decorative** (`isDecorative`, `packages/artboard/src/template-rules/decorative.mjs`, shared by the
  validator and the clean-up tool): an element with a decoration kind
  (`deco`, template-semantics.md, Roles); else one without a `role` that is not a text (an
  untagged shape, line or picture); a group only when every child is decorative. Never
  decorative: any element with a role (titles, body, buttons, labels, figures, dates,
  pictures, logos, sections, collections and items) and a text without one.
- **Choreographer** (7.12, `animation/choreograph.ts`): the websites' `scroll-fade` piece goes
  to the first band's largest shown element with a decoration kind (`deco`) other than
  `ground` (the band's own background) or `card` (a panel under content), on the first screen; a band without one
  gets none. It never falls back to the hero picture or the title.
- **Validator** (template-only, `scrollFadeProblems` in `scripts/validate-rules.mjs`): a
  template with `scroll-fade` on an element that is not decorative fails, naming the page,
  the element and its role.
- **Clean-up** (`packages/templates/tools/scroll-fade-deco-only.mjs`): removes `scroll-fade`
  from every element that is not decorative, keeps the element's other effects (an emptied
  `animations` goes, an `animation` that was the fade goes), drops `scroll-fade` from
  `motion.palette` when no element keeps it, writes only those bytes and reports the counts
  removed and kept by element kind. Run over the catalogue on 2026-11-03.
- The motion showcase (9.15) still demonstrates `scroll-fade` on its sample title: it shows
  what the effect does, not how a template uses it.

Acceptance (`packages/templates/src/scroll-fade-deco.test.ts`): `decoration is an element
with a kind, an untagged shape or picture, or a group of them`, `validate rejects scroll-fade
on a title, a picture, a button or a group with content`, `the clean-up removes scroll-fade
from content and keeps decoration, the other effects and the file's formatting`, `the
clean-up drops scroll-fade from the palette when nothing keeps it`; choreographer
(`animation/choreograph.test.ts`): `a website's scroll fade goes to a hero decoration, never
the hero picture or the title`.

### 9.35 Professional motion: text parameters and word swap (owner decision, 2026-11-14)

From the professional-motion audit (pro-motion item 4): kinetic type needs its own rhythm,
and a rotating word slot needs one element, not one text per word with hand-made times.

**Text parameters.** `text-rise`, `text-blur` and `text-pop` take three more parameters,
shown as range rows in the Animate panel (`catalogue.ts`), each absent meaning today's look:

| Parameter  | Meaning                                               | Range | Default                                                                            |
| ---------- | ----------------------------------------------------- | ----- | ---------------------------------------------------------------------------------- |
| `stagger`  | ms between one segment's start and the next           | 0–500 | `text-rise`: 90 by line, 60 by word, 24 by grapheme; `text-blur` 60; `text-pop` 50 |
| `distance` | how far each segment travels, % of its own height     | 0–300 | `text-rise` 115; `text-blur` and `text-pop` 0                                      |
| `blur`     | px of blur each segment starts with, sharp at its end | 0–40  | `text-blur` 10 (its existing parameter); `text-rise` and `text-pop` 0              |

The stagger still shrinks so the last segment starts within the run (as now). Reduced motion
and PowerPoint are unchanged. The blur is the filter cost `text-blur` already has (its budget
of 12 blurred segments at once applies to all three). In the video export blurred segments are drawn by
the player frame by frame, as `text-blur`'s always were; unblurred ones stay cut from glyph
pictures. The stagger's default depends on the split, so the registry holds none for it:
the Animate panel shows the split's default (`effects/text-stagger.ts`, from the effects' own
numbers) and follows a change of the split; a stagger set back to it is removed.

**Word swap** (`word-swap`, entrance, label "Word swap", group text). One text element
shows several words in turn in the same place, each leaving upwards through a mask while
the next rises in, and ends on the element's own text.

- `words`: the words shown before the element's own text, separated by `|` (at most 12
  words and 200 characters; empty: the effect is a `text-rise`). So a slot "Ideas →
  Brands → Stories" is a text "Stories" with `words` "Ideas|Brands", and every static
  export, PowerPoint and print show "Stories" (1.6).
- The run is split evenly between the words and the element's text. The first rises in
  at the start; each change is a swap of `swap` ms (default 300, 100–1000): the old word
  rises out with `leave` while the new one rises in with the step's easing (`reveal`).
  With `split: 'grapheme'` each word's graphemes swap `stagger` ms apart (default 24);
  else the word moves as one.
- Each word is laid out as the element's text (its style, box and alignment); a longer
  word wraps as the text would. The mask is the text box.
- Default duration 2400 ms; reduced motion: a fade in of the element's own text; PowerPoint:
  fly in of the element's own text (lossy, listed); video: exact.
- The Animate panel shows `words` as a text field ("Words before the text, separated by a
  vertical bar": a `|` in a dictionary key marks its context, i18n.md), `swap` as a range and the split choice; the field is a new `text` parameter control
  (`ParamSpec` `control: 'text'`; its `max`, 200, is the field's `maxlength`). Each change
  of the words, the swap time or the split is one undo step.

Acceptance (`animation/effects/text-params.test.ts`, `animation/effects/word-swap.test.ts`,
`components/panels` tests): `stagger sets the time between segments`, `distance sets how
far a segment rises`, `blur starts each segment blurred and ends sharp`, `absent parameters
keep today's look`, `word swap shows each word in turn and ends on the element's text`,
`word swap with no words is a text rise`, `a static export shows the element's own text`,
`the Animate panel shows the words field for word swap`, `the panel's stagger default is the
split's`, `the words field is limited to 200 characters`, `stagger shows the split's default
when absent`, `word swap edits its words, swap time and split, each as one undo step`.

### 9.36 Nothing shows before an entrance starts (2026-11-14)

Found in the pro-motion proof reels: a `decode` label showed scrambled characters ("8RGV
7AY") in the MP4 from its scene's start until its step began, and round-capped draw-ons
left a dot before they drew. In the player (preview stage, present mode, HTML export) both
were hidden; the faults were in the video export and in the stroke's dash.

- **Video export.** A layer the player draws (a sampled layer: text segments, strips,
  strokes drawn along their length, overlays) waits for an entrance at the entrance's first
  frame only while its element is shown already (an entrance after an earlier one). Before
  an element's first entrance, or its group's, the layer is not drawn, as the player hides
  it (`pageOps`, the sampler's `visible`). This was the one cause for `decode`,
  `flip-board`, `odometer`, `text-blur`, `letters-converge` (split), draw-ons and the
  other effects the player draws; effects drawn from glyph pictures (`text-rise`,
  `text-pop`) were already hidden.
- **Dash.** A stroke draws with `stroke-dasharray: L 2L` and an offset from `1.01 L` to 0.
  Undrawn, the dash ends before the path's start: a dash ending exactly on it has no length
  but still paints a round or square cap's dot. The long gap hides the rest of a stroke
  whose length came out short instead of drawing a second dash on it.
- **Arcs.** `pathLength` and `pathPoints` (effects/path.ts) follow an SVG arc, `A`, along
  its ellipse (SVG 1.1, F.6.5), flattened as curves are. Before, an arc went straight to its
  end, so a circle written with arcs measured about 64 % of its length and its remainder
  drew as stray dashes before the start; routes along arcs now keep their follower's pace.

Acceptance (`export/video/before-start.test.ts`, `animation/draw-on.test.ts`,
`animation/before-start-dom.test.ts`): `decode shows nothing before its step starts`,
`%s (%o) shows nothing before its step starts`, `a round-capped draw-on is not drawn before
it starts`, `a second entrance still waits at its first frame, drawn by the player`, `a
round-capped draw-on paints nothing before it starts`, `an arc path draws no dashes before
its start`, `a length measured short still shows no second dash before the start`, `%s:
hidden with its strips until its step starts, shown from then on`.

### 9.37 Text stream (2026-11-21)

An AI answer arriving, as in the peer's UI film (its streamed answer): uneven bursts of
letters, each coming into focus, with a small glowing dot at its head. The typewriter types at
an even rate with a caret; this is its own effect (`text-stream`, `animation/effects/
text-stream.ts`, label "Text stream", group text, text boxes only), built on the segment
machinery: each grapheme has its own keyframes (`SegmentPlan.per`), the dot is a runtime
piece (`SegmentPlan.dot`, pieces.ts).

- **Bursts.** The animated graphemes (spaces left out; a word of a shaping script stays whole,
  as 1.9 splits them) arrive in bursts of 1-4, seeded by the element's seed
  (`mulberry32`), the next burst 40-85 ms after the one before; every grapheme of a burst
  shows at the same moment. A burst never runs past a line break, and the burst after one
  waits `params.pause` ms more (0-2000, default 100).
- **Each grapheme** goes from opacity 0 and 3 px of blur to opacity 1 and none over 140 ms,
  eased out (`cubic-bezier(0.5,1,0.89,1)`), and stays.
- **Duration.** The bursts keep their own pace (about 25 ms a grapheme) from the step's
  start and the text then holds to the step's end; when the last grapheme would come into
  focus after the step's end, every time is scaled so that it does so at the end (a long
  text streams faster, never cut). Default duration 1600 ms.
- **Head dot.** `params.size` px (0-40, default 8; 0: none), `params.color` (a plain CSS
  colour, default the text's colour), a round dot with a soft glow (`box-shadow` 1.5 × its
  size). It shows when the first grapheme does, sits half its size after the last grapheme
  shown, centred on its line, and fades over 300 ms once the last grapheme is in focus
  (ending by the step's end).
- **Every path.** The sampler gives each grapheme's frame (`segments`); the player, the HTML
  export and the MP4/WebM export (which captures the player's segmented steps frame by
  frame) draw the same graphemes and the dot; the dot, like the typewriter's caret, is laid
  out by the player and is not in the sampler's state. HyperFrames carries the end state with
  the existing notice for text segments (5, as the typewriter's). Reduced motion: a fade, as
  the typewriter. PowerPoint: a fade, listed as lossy.
- **AI and templates.** `addAnimation` takes `text-stream` for text boxes only (refused on
  other elements, as the text effects); `guide animation` describes its params; the
  template validator checks `size`, `pause` and `color`.
- **UI.** The Animate panel's text group lists it with its colour, size and pause
  (the labels Color, Size and Pause exist); its label and description are new English strings
  (translation queue TR12).

Acceptance (`animation/effects/text-stream.test.ts`): `bursts hold 1-4 graphemes`, `bursts
come 40-85 ms apart and a line break pauses`, `a grapheme is half in focus 70 ms into its
burst`, `a long text is paced to end with the step`, `the dot rides after the last grapheme
shown and fades when the text is in`, `the same seed streams the same`, `reduced motion fades
it in as the typewriter`, `addAnimation takes text-stream for a text box only`.

### 9.38 The families' last effects (2026-12-31)

The ids the families named without a module (9.20). Each is one module like its neighbours,
played by the same keyframes, overlays, masks, segments and pieces in the editor's preview, the
video export and exported pages. `descend` is not built.

| Id             | Kind     | Params (defaults)                         | How                                                                                                                                                                                                                                                                                                                                                                                                                                       | Reduced | PPTX         |
| -------------- | -------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------ |
| `scan`         | entrance | `from` top, `color` `#8fe9ff`, 1200 ms    | a bar (60 px at 1080, at most a quarter of the way) crosses from `from`; the clip's edge is the bar's bright front, and the bar leaves the box after it (the neighbour `row-build` has no bar and moves in rows)                                                                                                                                                                                                                          | fade    | wipe (lossy) |
| `brush-write`  | entrance | 1200 ms; the step's `split` by letter     | word after word, each taking its share of the run by its length, uncovered along its reading direction (from the right in Arabic and Hebrew words) by a clip of nine seeded bristles that part as the brush sets down and close as it lifts (the neighbour `chalk-write` goes letter by letter with a straight edge and a wobble)                                                                                                         | fade    | wipe (lossy) |
| `contour-rise` | entrance | `stagger` 120, 1200 ms                    | on a group each contour draws on (`draw-on`; a child without a stroke or an outline fades), the largest box, the lowest level, first, whatever the document's order (`inscribe` keeps that order); a lone stroke draws on; anything else, a shape without an outline too, arrives through the mask `contour-rise`: a seeded relief in eight levels, each drawn round its middle. The levels are the mask's own, not read from the picture | fade    | fade (lossy) |
| `gate-weave`   | loop     | `amount` 1.2 px at 1080, 2000 ms          | held at 24 frames a second (a period over 2.5 s in 60 frames): two seeded waves of whole turns a period within `amount`, the brightness within 2 %, and on a picture two specks of dust a period, two frames each. A picture moves inside its frame, enlarged past the weave. Half a pixel, as 2.9 first had it, cannot be seen; the grain is the film setting's or `shader-bg` `film-grain`'s                                            | none    | left out     |
| `neon-hum`     | loop     | `glow` 5 px, 8000 ms                      | the glow breathes about every two seconds with the brightness up 6 %; one seeded double dip a period (60 ms each, to 0.55, 210 ms apart: under three flashes a second; a period under a second has none); at rest at the period's ends                                                                                                                                                                                                    | none    | left out     |
| `rack-focus`   | camera   | `amount` 0.005 of the page width, 1200 ms | the focus goes from depth −1 to the page plane; an element's blur is its distance from the focus times `amount`, so the far layer starts sharp and ends soft and a layer between is sharp on the way. It plays when the page opens, not over its whole time, and holds. A far picture grows under its frame so the blur leaves no soft edge. Page furniture (depth null) stays sharp                                                      | none    | static       |

`grid-scroll` is not an effect of its own: it is the look `grid-floor` of `shader-bg` (9.14), a
perspective floor whose lines pass every two seconds. The synthwave voice names it among its
showpieces, under 7.12's gate; its loop is the family's `neon-hum`.

A glow is drawn in `currentColor` on the element's own box, while a text's colour is set on a
node inside it, so `neon-on`, `fire-flicker` and `glow-up` glowed in the page's text colour, black
as a rule. The box of an element with one of them (and `neon-hum`) now has the colour of its text,
or of its shape's fill, else outline (`glowColor`).

Auto-animate plays `gate-weave` on the page's hero picture and `neon-hum` on its title. Not
built: a choice of the two depths of `rack-focus` (two new controls, two new file fields).

Acceptance (`animation/family-effects.test.ts`): `scan uncovers the element behind a bar that
keeps to the edge and leaves the box`, `scan comes from the side asked for and takes a hex colour
only`, `brush-write writes word after word, a longer word for longer`, `brush-write's edge is
ragged on the way, hides the word before and clears it after`, `brush-write runs from the right in
Arabic`, `contour-rise draws a group from its outermost contour in`, `contour-rise draws a lone
line on and takes a picture level by level`, `rack-focus pulls from the far layer to the page plane
and holds there`, `rack-focus keeps a far picture in its frame while it blurs`, `gate-weave holds
24 frames a second, stays within its amount and loops at rest`, `gate-weave moves a picture in its
frame, enlarged past the weave`, `neon-hum breathes and flickers twice a period, no faster than
three a second`, `a glow takes the text's or the shape's own colour`, `synthwave has its floor grid
as a shader look; its loop is the family hum`, `reduced: the two loops do not play; the entrances
fade`.

### 9.39 A text's exit by line, word or letter (2026-12-31)

`fade-out`, the four `fly-out-*` and `zoom-out` take `split`: `none` (the default: the text as
one), `line`, `word` or `grapheme`, and `stagger` (ms between segments, 0–500, default 40; it
shrinks so that every segment keeps at least half of the step). Each segment leaves as the whole
text does: the same way, distance and easing. Text boxes only: on anything else, on WordArt's
warped text and with an unknown value, the element leaves as one. Under a stop-motion easing
(`on-twos`, `on-threes`) each segment holds its frames from its own start, over the effect's own
easing, as in text rise, text focus and text pop: its run is whole frames, so the text may be done
up to a frame early. The run of lines, which are counted only when the text plays, is that of two
lines or of the text's own line breaks (`animation/effects/text-params.test.ts`: `on-twos and
on-threes hold each segment for whole frames over its own easing`).

- `split` is a parameter, not the step's own `split` field, which these effects never read, so no
  existing document changes.
- Segments wrap the text anew, so in the player a split exit is mounted when it starts, not at
  the start of the page as other steps are: the entrance's segments keep playing until then, and
  one that is still playing gives way (in the video export too). At its
  end the text is hidden as after any exit. The video export draws the segments from the text's
  pictures, as an entrance's.
- Reduced motion: the text fades as one. PowerPoint: the exit of the whole text, without the
  segments; the export notice names the effect, as it does a split entrance's.
- The Animate panel shows Split and Stagger for these exits when only text boxes are selected.
  `addAnimation` and `setAnimation` take both in `params` (`guide effects`).

Acceptance (`animation/effects/exit-split.test.ts`): `an exit split by word moves each word as
the whole text leaves, in turn`, `a text's exit by word is the whole text's in PowerPoint,
and the notice names it` (`pptx-artboard/tests/motion.test.ts`), `an exit without a split, or on a shape, leaves as one`,
`reduced: a split exit fades as one`, `a split exit on warped text leaves as one: its
letters are the picture's`, `an entrance that ends during a split exit leaves the exit's words`, `a split exit leaves the entrance's segments alone until it
starts (sampler)`, `mounts when it starts, not over the entrance's segments, and hides the text at
its end`.

### 9.40 Words of a right-to-left line (2026-12-31)

A text effect puts each word or letter into a box of its own, and the browser orders boxes as
signs without a direction: the words of an Arabic or Hebrew line stood left to right while they
moved and jumped at the end. In text with a right-to-left word or paragraph each word therefore
stands between two marks of its own direction (U+200F, U+200E) while the effect plays; a number
takes the direction of the word before it, and a number in pieces (10:30, 31/12/2026) stays in
one left-to-right piece. The text itself never changes. Other text is wrapped as before.

Known: played letter by letter, brackets around a number inside a right-to-left line stand the
other way round until the end.

Acceptance (`animation/batch1b.test.ts`): `the words of a right-to-left line keep their places:
marks around each, a number in one piece`.
