<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: auto-animate decision rules

Part of [motion.md](../motion.md).

## 7. Auto-animate decision rules

Auto-animate v2 extends v1 (`autoAnimate(page, mode, size, index)`, docs/spec/editors.md)
from "which elements, in which order" to "which family, which palette, which
choreography". It stays pure: a document in, a document out, the same output for the same
input.

### 7.1 Inputs

| Input           | From                                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Category        | Template `category` (gallery) or the document kind (`deck`, `site`, `app`, `design`) plus page size for user documents                         |
| Styles          | Template `styles` (first non-profession style first), else the document's `design` record (stylepick)                                          |
| Looks           | Template `looks`                                                                                                                               |
| Tags            | Template `tags` (formats, subjects, seasons: `tier list`, `wedding`, `winter`, `parody`)                                                       |
| Roles           | Element and page roles, `section` kinds, `deco` kinds (template-semantics)                                                                     |
| Geometry        | Boxes, sizes, reading order (v1), bands and columns, symmetry axis (pairs of similar elements mirrored about the page centre), repeated shapes |
| Pictures        | The image library record (`assets/library.json`): `cutout`, `derivedFrom`, `subject`, `palette`, focus point; inlined SVG or raster            |
| Paths           | Shapes with a `path` (routes, connectors, ornament lines), lines, rails                                                                        |
| Text            | Countable numbers (Count up rules), time ranges (4.18), script (splitting, direction), word counts                                             |
| Existing motion | Element animations, page transitions and times already in the template (7.8)                                                                   |

### 7.2 Pipeline

1. **Gate** (7.6): is this template animated, and how much (full, intro, subtle, none)?
2. **Family** (3.1).
3. **Look modifiers** (7.3).
4. **Content type per page** (7.4): which choreography of section 4 applies.
5. **Palette** (7.5): the 3–5 effects the document uses, chosen once.
6. **Plan each page:** v1's units and order, then the choreography assigns palette slots,
   the hero gets `S`, and the variety rules (7.7) adjust.
7. **Budget and limits:** timing (1.3), clicks, loops, performance (1.8); compress or drop
   the lowest-priority effects (loops first, then signatures on non-hero elements).
8. **Write:** element `animation`/`animations`, page `transition`, `advanceAfter`,
   `camera`, element `depth` only where inference would be wrong, and `doc.motion`.
9. **Report:** per template, the family, palette, what PowerPoint will simplify, and any
   rule that fired a fallback; frames at 0, 25, 50, 75 and 100 % of each page's sequence
   for review (the templates review loop already renders such frames).

### 7.3 Look modifiers

| Look                                                   | Effect on the plan                                                                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `full-bleed`                                           | Page camera `push-in` or `drift` on the ground picture (video, title pages)                                          |
| `shaped-pictures`                                      | Pictures reveal through their own mask shape (`iris` generalised to the mask)                                        |
| `oversized-type`, `typographic`                        | Text is the hero: the title takes `S` if the family has a text signature, else `text-rise` by word at `scene` length |
| `editorial-layout`, `modular-grid`                     | Strict reading order and equal staggers; `grid-ripple` for collections                                               |
| `asymmetric`                                           | Staggers follow the visual weight (largest first), not only reading order                                            |
| `central-composition`                                  | Reveals from the centre: `iris`, centre-out ripples                                                                  |
| `split-layout`                                         | The two halves enter from their outer edges towards the split                                                        |
| `diagonal-layout`                                      | Directional effects use the layout's diagonal angle                                                                  |
| `horizon-layout`                                       | Reveals open from the horizon line up and down                                                                       |
| `frame-layout`                                         | The frame draws first (`draw-on` from the centre), the content after                                                 |
| `long-scroll`                                          | Websites: pinned scrollytelling and sticky stacking are allowed (6.4, 6.5)                                           |
| `theatrical`                                           | `curtains` transition on title and closing pages; `spotlight` heroes                                                 |
| `dark-ground`                                          | Light-up effects (`spotlight`, `neon-on`, `glow`) preferred                                                          |
| `still-life`                                           | `light-sweep` or `spotlight` on the subject                                                                          |
| `material-study`                                       | `carve` or `sheen` on material pictures                                                                              |
| `pattern-field`                                        | `pattern-grow` on the pattern                                                                                        |
| `color-block`                                          | `block-slam` for blocks                                                                                              |
| `two-color`                                            | `plate-register` with two plates even outside screen-print                                                           |
| `negative-space`                                       | Longer holds; one element at a time                                                                                  |
| `record-sleeve`                                        | A round picture or disc slides out of its square sleeve (`fly` from behind the square, `glide`, 900)                 |
| `packaging-inspired`                                   | `fold-unfold` on the main panel                                                                                      |
| `landscape-illustration`, `architectural-illustration` | Depth layers by vertical position (lower is nearer) for `drift`                                                      |
| `tactile-illustration`                                 | `stop-motion` modifier on entrances                                                                                  |
| `manuscript-inspired`                                  | `illuminated` choreography for initials and gold                                                                     |
| `textile`                                              | 3.1 rule 3                                                                                                           |
| `printmaking`                                          | 3.1 rule 3                                                                                                           |
| `writable-grid`                                        | Print look: no motion (the category gate already excludes most)                                                      |

### 7.4 Content type detection

Per page, the first rule that matches (page role first, then structure):

1. Meme format by tags or page name (4.24).
2. Page role (`title`, `section`, `stats`, `timeline`, `team`, `comparison`, `quote`,
   `closing`, `agenda`, `picture`, `two-content`, `content`; site and app roles map to 4.16
   and 4.17).
3. Structure without a role: a timeline or route (4.7); a chart as the largest element
   (4.6); three or more stat groups (4.5); a collection with prices (4.14); a collection
   of pictures with names (4.10); three or more similar pictures (4.11); a map (4.12); a
   single cut-out with a price or title (4.13); a quote with an attribution (4.9); two
   columns of matching structure (4.8); a title with a list (4.4); else the cover rule for
   a document's first page and the content rule for the rest.
4. Single-page designs (posts, banners, invitations, cards, announcements, logos): 4.20 and
   4.21, with the structural choreographies above for their parts (a post with a stat group
   counts it up).

### 7.5 The palette

Chosen once per document, recorded in `doc.motion.palette`:

| Slot | What                                      | Chosen from                                                                                        |
| ---- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `S`  | Signature entrance                        | The family's entrance (member variant)                                                             |
| `T`  | Title and text effect                     | The family's fits: `text-rise`, `text-blur`, `text-pop`, `track-in`, `chalk-write`, `brush-write`… |
| `P`  | Secondary picture effect                  | The family's fits: `iris`, `focus-in`, `ken-burns`, `drop`, `scale-in`…                            |
| `X`  | Primary transition                        | The family's transition                                                                            |
| `X2` | Section and closing transition (optional) | A second transition from the family's fits, or `X` with the opposite direction                     |
| `L`  | Loop (optional)                           | The family's loop, by category gate                                                                |

Consistency: every page draws from the palette; generic effects outside it (`rise`,
`fade`, `count-up`, `draw-on`, `route-draw`, `chart-grow`) are always allowed because they
carry structure, not personality. A deck therefore has 3–5 personality effects.

### 7.6 Category gates and shares

The gate is deterministic: `h = fnv1a(templateId + ':motion') mod 1000`.

| Category                                                                                                                                                        | Animated                                         | Level                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| presentation                                                                                                                                                    | all                                              | Full: transitions on every page, entrances with the page, click steps for builds (v1); loops only on title, section, closing pages                                            |
| website                                                                                                                                                         | `h < 600` (about 60 %)                           | Full web motion: scroll reveal, hover, parallax, and the showy effects (6.4–6.7) where content fits. The other 40 %: hover states on links and buttons only (open question 1) |
| mobile-app                                                                                                                                                      | all (7.13; about 30 % until 2026-10-22)          | Material app motion: screen transitions, short entrances, presses, links between screens; no loops or signatures beyond the first screen                                      |
| video, mobile-video, social-story                                                                                                                               | all                                              | Full, timed, loops allowed                                                                                                                                                    |
| social-post, banner, invitation, card, announcement, quote, poster, flyer, infographic, photo-collage, youtube-thumbnail                                        | all (7.13; posts and the like about 80 % before) | Intro (4.20, 7.13): one entrance sequence, at most two subtle loops, no clicks                                                                                                |
| logo                                                                                                                                                            | all (7.13; about 80 % before)                    | Reveal (4.21)                                                                                                                                                                 |
| print and document categories: resume, business-card, letterhead, doc, worksheet, planner, calendar, newsletter, brochure, menu, certificate, email, whiteboard | none                                             | Still: transitions and times removed; static exports only (7.13)                                                                                                              |

Every document has an animation switch (never, follow the system's reduced-motion setting,
always), so a share gate no longer protects anyone from motion: every design that can
usefully move on a screen moves (owner, 2026-10-22; 7.13). Only websites keep the gate.

**Parallax share:** at least a third of the animated templates with pictures (a picture
role covering 25 % of a page or more) in each category get parallax (owner, 2026-10-21; B
package rule): all templates with cut-outs first, then templates whose family lists
parallax among its fits (photo, landscape, paper, toy, cartographic, atmosphere) by
ascending `h`, until the share is reached; the build step counts and fails below 34 %
(`at least a third of picture templates use parallax in each animated category`).

**Showy share for websites:** among animated websites, pinned scrollytelling, sticky
stacking, horizontal galleries and scrubbed heroes go to those whose content fits
(6.4–6.7), at most one showpiece per page.

### 7.7 Variety rules

- **No two adjacent pages alike:** a page's fingerprint (its transition, its hero's
  effect, its choreography, its stagger direction) differs from the previous page's in at
  least two of the four; the planner varies the stagger direction and the hero effect
  (between `S` and `P`) first, the transition (between `X` and `X2`) second.
- **Signature fatigue:** `S` on the cover, section and closing pages and on at most every
  other content page; the other content pages use `P` for their hero.
- **Directions:** a deck keeps one push direction (forward); variety comes from the
  transition type, never from random directions.
- **Loops:** one kind of loop per document, at most three loops a page.
- **Same template family, different templates:** the seed makes two templates of one family
  differ in origins, directions, flutter and tilt, never in the family's signature itself.
- **Choice by hash:** every choice between equals (which of two fits, a direction, an
  origin) is `fnv1a(templateId + ':' + pageId + ':' + slot) mod n`; no randomness at run
  time.

### 7.8 Existing motion

- A template whose elements already have animations is skipped (v1): its motion is
  hand-made.
- **Placeholder transitions:** a template in which every page has the same transition and
  duration (for example the uniform `fade 550` many deliveries carry) has not been
  choreographed; v2 replaces those transitions with the palette's. Varied hand-set
  transitions are kept (open question 2).
- A page's own `advanceAfter` is kept unless a time label disagrees with it (4.18).
- In user documents, anything in `custom` (`'animation'`, `'transition'`) is kept.

### 7.9 Tool and review

`packages/templates/tools/auto-animate.mjs` (v1) gains `--family <id>` (report only the
family's templates), `--v2` until v2 replaces v1, and `--frames` (renders the five frames
per page into the review folder). The validator checks the new fields (1.9), the gates and
shares (7.6), the per-page limits (1.3) and that every effect id exists.

Acceptance (`packages/artboard` animation and `packages/templates` tests): `auto-animate picks the
family of the first non-profession style`, `auto-animate gives a deck a palette of three
to five personality effects`, `no two adjacent pages share a fingerprint`, `the signature
is used only on hero elements`, `the gate gives the same answer for the same template id`,
`about 60 % of websites are animated, and every app, post and logo (7.13)`, `a time label sets
the page's time`, `placeholder transitions are replaced and hand-set ones kept`,
`auto-animate output is identical on two runs`.

### 7.10 Auto-animate v2 as built (2026-10-21)

7.1 to 7.9 made implementable. Where this section and the sections above differ, this one
says what the code does and why.

**Where.** `packages/artboard/src/animation/`:

| File                       | What                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `data/families.json`       | The 64 families (3.3 to 3.13): their slots, members and member variants; the stylepick taxonomy defaults (3.2); the humour tags (3.1, rule 5); the eleven groups of section 3                                |
| `data/motion-effects.json` | Every effect id of section 2 as v2 sees it: kind, default duration, and its live fallback (its PowerPoint column); transitions under `t:<id>`                                                                |
| `families.ts`              | `familyOf(template, categoryOf)` (3.1), `styleFamily`, `familySlots` (member variant and professional tier on top)                                                                                           |
| `choreograph.ts`           | `choreograph(template, options)`: the plan; `applyPlan(doc, plan)`; `existingMotion` (7.8); `resolveEffect` (fallbacks); `levelOf` and `gateHash` (7.6); `timeLabel` (4.18)                                  |
| `choreo/*.ts`              | The choreographer's parts, which `choreograph.ts` re-exports: `levels`, `effects` (the catalogue, `resolveEffect`), `existing` (7.8), `geometry`, `types` (the plan), `suits`, `timing`, `scenes`, `apply`   |
| `auto.ts`                  | v1, unchanged in what it writes; an optional `notes` map tells v2 what each animated element is in its unit (`block`, `part`: rail, node, label, card, deco, figure, caption, mark; `large`; `node`; `flat`) |

The template tool (`packages/templates/tools/auto-animate.mjs --v2`, its core in
`auto-animate-core.mjs`, the run and report in `auto-animate-v2.mjs`) and the tests read
the same functions. v1 stays for the editor's Animate panel until v2 replaces it there.

**Inputs and output.** `choreograph(t, { categoryOf, registered?, cutout?, parallax?, level? })`
takes the template (id, category, styles, looks, tags, pages, `motion`), each style's
taxonomy category (stylepick `styles.json`), whether a picture is a cut-out (the picture
library's `cutout`), and whether the template is in its category's parallax set. It
returns the plan: the level, the family, the palette, `doc.motion`
(`{ family, palette, version: 2 }`, the palette being the slots the pages use), and per
page each element's effects (the first is `animation`, a loop, hover or scroll effect
goes in `animations`, so an element with only a hover has no `animation`: `splitEffects`;
files that have one there still read, as every reader takes both), the elements whose earlier auto-made effects come off, the
transition (`undefined` keeps the page's own, `null` takes it away), the camera, the
time and the depths it writes; and a report (intended ids, written ids, fallbacks,
notes). Same input, same plan: every choice between equals hashes the template's id.

**Gate (7.6).**

| Category                                                | `gateHash(id) = fnv1a(id + ':motion') mod 1000` | Level                                                |
| ------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------- |
| presentation, video, mobile-video, social-story         | any                                             | `full`                                               |
| website                                                 | `< 600` / else                                  | `full` / `hover` (hover states only, 9.5 decision 1) |
| mobile-app                                              | any (7.13; `< 300` before)                      | `subtle`                                             |
| the intro categories (7.13)                             | any (7.13; `< 800` before)                      | `intro`                                              |
| logo                                                    | any (7.13; `< 800` before)                      | `reveal`                                             |
| every other category; any template with `writable-grid` | –                                               | `none` (print-first: the plan is skipped)            |

A template that auto-animate animated before and that the gate now leaves out gets its
auto-made effects, transitions and times taken off (v1's own draw differed from the
gate); hand-made motion is never touched.

**Family (3.1).** The first style that is not `prof-*`: its entry in a family's
`members`, else its taxonomy category's default; tags `meme`, `tier list`, `alignment
chart`, `starter pack`, `iceberg`, `galaxy brain`, `bingo` choose `meme`, and `parody`,
`90s`, `retro web`, `under construction`, `web1`, `geocities` choose `kitsch-web`; the
`printmaking` look moves a non-print family to the template's print style's family
(else `relief-print`), the `textile` look to `weave-knit` (tags with knit, weave,
carpet, rug, kilim, basket, bead) or `stitch-textile`. Only profession styles: the
`professional` family, `warm` tier for food-drink, creative-services,
retail-fashion-beauty, leisure-travel-events and education-culture-media, `luxury` for
prof-luxury, prof-fragrance and prof-jewelry, else `calm`. A second style in another
family is recorded as `secondary` (rule 4; not used on pages yet). Every one of the
1,103 style ids resolves (`every style resolves to one motion family`); 3.3 to 3.13 list
which members are explicit.

**Slots.** Each family (and member variant) names:

| Slot                                             | Use                                                                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `S`                                              | The page hero's signature entrance; `cutoutS` for a cut-out hero, `svgS` for an SVG hero, `appS` for an app's first screen                                |
| `title`                                          | A title signature (chalk, ink wash, neon, Art Deco, hand-lettering): the title takes it on signature pages and the hero picture takes `P`                 |
| `T`                                              | Text effects (titles, web headings); one is picked by hash, skipping `never`                                                                              |
| `P`                                              | Picture effects for non-hero pictures and for heroes on pages without the signature; one picked by hash                                                   |
| `card`                                           | Cards, items and groups (default `rise`)                                                                                                                  |
| `X`, `X2`                                        | Transitions: `X` between pages, `X2` into section and closing pages; `cut` is no transition                                                               |
| `L`                                              | The document's one loop kind                                                                                                                              |
| `camera`                                         | The page camera move (`drift`, `push-in`, `pull-out`)                                                                                                     |
| `easing`                                         | An easing for personality entrances (`on-twos` for stop-motion families, `on-threes` for pixel and kitsch)                                                |
| `count`                                          | `odometer` or `flip-board` instead of `count-up`                                                                                                          |
| `accent`                                         | The deck's one accent: a `stamp` on the closing page's short label                                                                                        |
| `stagger`                                        | A minimum delay between units (Swiss 80, comics 300, picture books 400, quiet 150)                                                                        |
| `never`                                          | Effects the family never uses (filters `T` and `P`, the look modifiers, round-picture irises)                                                             |
| `parallax`, `cuts`, `web-transition`, `lookSwap` | Lists parallax among its fits (7.6); reels cut every third page (4.18); websites keep page transitions (9.5, decision 5); looks may replace its signature |

Humour families: the WordArt bounce (`kitsch-web`) and the caption slam (`meme`) are
their `T`, so the hero picture keeps `S` (8.4, 8.10).

**Look modifiers (7.3) as built.** A look changes the signature only of families whose
signature is a generic reveal (`lookSwap`: photo-editorial, photo-aerial,
photo-cinematic, natural-history, vector-flat, vector-3d, interface-ui, professional);
material and assembly signatures stay.

| Look                                                   | Change                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------- |
| `theatrical`                                           | `S` spotlight; `curtains` into the cover and the closing page |
| `dark-ground`                                          | `S` spotlight                                                 |
| `still-life`                                           | `S` light-sweep                                               |
| `material-study`                                       | `S` carve                                                     |
| `pattern-field`                                        | `S` pattern-grow                                              |
| `two-color`                                            | `S` plate-register with two plates                            |
| `packaging-inspired`, `record-sleeve`                  | `S` fold-unfold                                               |
| `central-composition`                                  | `P` iris                                                      |
| `color-block`                                          | `card` block-slam                                             |
| `tactile-illustration`                                 | `easing` on-twos                                              |
| `oversized-type`, `typographic`                        | a title signature `text-rise` by word, 1200, when none        |
| `full-bleed`                                           | `camera` push-in                                              |
| `negative-space`                                       | staggers × 1.3                                                |
| `landscape-illustration`, `architectural-illustration` | the template joins the parallax candidates                    |
| `writable-grid`                                        | no motion                                                     |

A picture with a mask or a round frame reveals by `iris` wherever it is (the
`shaped-pictures` rule, per element) unless the family never irises (the humour
families). Not built: `split-layout`, `diagonal-layout`, `horizon-layout`, `asymmetric`
directions, `frame-layout` (borders stay still, v1), `long-scroll` showpieces (batch 3),
`manuscript-inspired`.

**Content per page (7.4).** Decks and videos: the page role (`title` or a first page
without one is the cover; `section`, `closing`, `content`, `two-content`, `comparison`,
`picture`, `quote`, `stats`, `agenda`, `team`, `timeline`), the last page of three or
more is the closing page, and a content page with a timeline or route is a timeline
page. Websites, apps, logos and the intro categories are one kind each. A `meme` template
tagged `tier list` is a tier list (4.24; the other formats play the family's generic plan).

**The plan of a page.** v1 plans the page without its old effects (units, reading
order, clicks, timelines, recurring headers and every never-animated element as in v1);
v2 keeps its order, its clicks and its delays and decides each effect:

| What (v1's unit and part, the element)                                                                                | Effect                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| The hero picture (largest of 15 % of the page or more; websites: of a viewport, in the hero band) on a signature page | `S` (`cutoutS`, `svgS` where they apply); a material signature on a cover, section, closing or picture page plays at `scene` (1800)                |
| The hero picture on other pages                                                                                       | `P` (iris when shaped)                                                                                                                             |
| A ground hero (deco `ground`, or 85 % of the page)                                                                    | `fade` (900 on the first page, else 1400) and the page camera (4.2)                                                                                |
| The title as hero, or a title                                                                                         | `title` on signature pages of title-signature families, else `T`                                                                                   |
| A chart as hero, or a chart                                                                                           | `chart-grow`                                                                                                                                       |
| A timeline's rail                                                                                                     | `route-draw` from the reading start (horizontal), `wipe` from the top (vertical), 1200                                                             |
| A timeline's node / label                                                                                             | shapes `squash-pop` (else the family's card), pictures `iris`, text `rise`; labels `rise`                                                          |
| A figure v1 counts up                                                                                                 | `count-up` (or the family's `count`), 1600 when it is a large figure                                                                               |
| `quote`                                                                                                               | `text-blur` in families whose `T` lists it, else `text-rise`, 900                                                                                  |
| `cta`                                                                                                                 | `scale-in`, easing `overshoot`, 500                                                                                                                |
| Website headings outside cards                                                                                        | `T`, 700                                                                                                                                           |
| Other text (subtitle, body, eyebrow, label, date…)                                                                    | `rise` with v1's duration; `brand`, `nav` fade                                                                                                     |
| Rules (lines; shapes at most 12 px thick and six times longer)                                                        | `draw-on` from the page's side                                                                                                                     |
| Other pictures, a picture's frame                                                                                     | `P` (800 when under 15 % of the page), iris when shaped                                                                                            |
| Cards, their decoration, items, groups                                                                                | `card`                                                                                                                                             |
| Icons; logos, QR codes; tables                                                                                        | `scale-in` 400; `fade`; `fade`                                                                                                                     |
| App screens (`subtle`)                                                                                                | `rise` 8 px 280; the first screen's largest picture `appS` or `S` 450; `cta` `scale-in` 300; count-up 600; rules `draw-on` 240                     |
| Logos (`reveal`)                                                                                                      | the mark: SVG and shapes `draw-on` 700, a raster mark `S` 900; the wordmark `track-in` (when `T` lists it) or `text-rise` 700; the rest `fade` 400 |

Every page: elements in a website's `footer` band never animate; the first unit after a
picture hero waits for a third of the hero's duration (900 at most); directional
effects alternate sides page by page from the reading start (8.1); signature pages are
the cover, section, closing and picture pages, every web page, intro and logo, and every
other content page (signature fatigue, 7.7).

**Routes (4.7).** A connector, ornament line or role-less shape drawn as a `path` across
40 % of the page or more, with three or more nodes (shapes, pictures, cards whose centres
lie within 6 % of the page of it; nodes within 3 % of the route's length are one node):
the route `route-draw`s 300 after the title starts, at 600 px/s (1200 to 2600); each node
starts when the head reaches it, its labels (text nearest it, within 13 % of the page)
100 later (`rise` 320); an ornament line near the route's end `draw-on`s 500 when the head
arrives. Routes are the one decoration that moves: they are content structure, as v1's
rails are.

**Tier lists (4.24, 8.10).** The top text `T` at 0; the `item` rows, top to bottom,
`block-slam` from 300, 80 apart; the pictures in the rows `tier-drop` from 800, 140
apart, best row first; the bottom text `T` at 2200 or after the last drop; the last
item of the worst row takes the loop. Budget 3000.

**Budgets (1.3).** The automatic sequence is fitted (delays scaled down to 40 ms at
least, then durations to 70 % at most): presentations and videos 3000, 3600 on a cover,
section, closing or picture page with a 1800 signature, 4000 with a timeline or route;
intro 2500; logos 1500, 2400 with a signature; apps 600 (blocks 40 apart, at most eight
staggered, durations cut to end by 600); websites none (each element plays as it is
scrolled to).

**Transitions.**

| Where                                                                         | Transition                                                                                      |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Decks and videos, first page                                                  | `fade` 900 (from black)                                                                         |
| The same picture as the page before (largest picture's `src`)                 | `morph` 900                                                                                     |
| Reels of families with `cuts` (cinematic, neo-brutal, meme), every third page | none (a cut)                                                                                    |
| `theatrical` look, cover and closing                                          | `curtains`                                                                                      |
| Section and closing pages                                                     | `X2`; `parallax-push` when the template is in the parallax set and `X2` is a plain push or fade |
| Other pages                                                                   | `X`; `parallax-push` when the template has cut-outs and the family lists parallax               |
| Apps (`subtle`)                                                               | `fade` 300 into the first screen, `shared-axis` 300 after                                       |
| Websites                                                                      | none, except `kitsch-web` (`X` from the second page)                                            |
| Intro, logo                                                                   | none                                                                                            |

Variety (7.7): adjacent deck pages must differ in two of transition, hero effect,
content and side; a page that does not swaps its transition between `X` and `X2`.

**Camera, depth and the parallax share.** Decks (cover, section, picture and closing
pages), videos, stories and the intro categories get the page camera when the page has
a ground hero (`camera` or `push-in`) or, in the parallax set, a picture of a quarter
of the page, a ground or a cut-out (`camera` or `drift`); cut-outs get `depth` 0.4.
Websites in the parallax set get `scroll-parallax` (trigger `scroll`) on the two largest
pictures of each band of 15 % of a viewport or more that it moves clearly (6.3, at least
12 px per 100 px of scroll; never nav or footer). Apps and logos
never. The parallax set (`parallaxSet`, the tool draws it over every template, so a
`--family` run gets the same set): per category, among the `full` and `intro` templates
with a picture of a quarter of a page (websites: of a viewport), every template with
cut-outs, then the families with `parallax`, then the rest, each by ascending gate hash,
until 34 % intend parallax (a camera, scroll parallax or a parallax push; a parallax push
plays as a push until it is built). The dry-run report prints the share intended and
written now per category.

**Loops.** The family's `L`, on: video, mobile-video and story pages; deck cover,
section and closing pages; animated websites; intro pages. Targets: `ken-burns`,
`deep-fry` the hero picture; `float` up to three cut-outs (one in intros); `wiggle`
the first CTA; `neon-hum`, `glitter`, `rainbow-cycle` the title; `blink` a short label,
eyebrow, caption, CTA or stat of six characters or fewer; `line-boil` the first SVG
picture; the tier list's last item. Overlay loops (`fall-loop`, `twinkle`, `gate-weave`,
`confetti`) and loops with no carrier are reported, not written. A loop not built plays
its fallback (`rotate-loop` and `hourglass` spin, `heartbeat` pulse) or nothing.

**Hover (websites).** `cta` → `hover-fill`, `nav` → `hover-underline`, `item` →
`hover-lift` (a large card; others the shadow alone, `distance` 0, 9.31), with trigger
`hover`; none is built yet, so nothing is written.

**Times (4.18).** Video, mobile-video and story pages: when every page has a time label
(`0–4초`, `00:00-00:10`, `4–8 s`: a clock range or a range with a unit; years never
match) and the labels follow each other, the page's time is its slot minus its incoming
transition; labels that do not follow each other are ignored and reported. Else the end
of the sequence plus the reading time (250 ms a word, 120 ms a CJK character, 2.5 to 8 s),
rounded to 100; stories at most 15 s; neighbours at least 300 apart (the page with more
words gets 300 more); the sequence is fitted into 45 % of the time; the last page holds
1000 more. A page's own time stays unless a label disagrees.

**Existing motion (7.8) and re-runs.**

| The template has                                                      | v2                                                                                                                                                   |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Element animations exactly as v1 plans them for the page without them | v1's work: replanned; v1's transitions and times are replaced                                                                                        |
| `motion.version` 2                                                    | v2's work: replanned (a `--family` re-run as effects land)                                                                                           |
| Any other element animations                                          | hand-made: skipped                                                                                                                                   |
| The same transition and duration on every page                        | placeholders: replaced                                                                                                                               |
| Varied transitions                                                    | hand-set: kept, except on a v2 re-run those v2 itself could have written (the family's transitions, as intended or as fallback, with v2's durations) |
| Its own page times                                                    | kept (v1's are replaced; v2 keeps the times it wrote)                                                                                                |

On the 7,214 templates (2026-10-21), the v1 check matches all 3,021 templates the first
bulk run animated and none of the 27 hand-made ones. Writing a plan and planning again
writes the same file (`auto-animate output is identical on two runs`).

**Fallbacks (9.3).** An effect is built when the registry has it: an element effect in
`EFFECTS` (`effects/index.ts`), a transition in `TRANSITIONS` (`effects/transitions.ts`),
`morph` or `random`, a camera move as a camera-kind effect; looked up when the plan is
made, so the same command writes more as effects land. An effect not built plays its
`data/motion-effects.json` fallback, following the chain to a built one: the PowerPoint
column of section 2, with parameters where the fallback has them (`scale-in` zooms from
0.92, a material reveal wipes from its side, an axis effect flies from the reading start).
Deliberate differences from the PowerPoint column: `odometer` falls back to `count-up`
(both export as a fade), `window-drag` to `fly-right` (a path needs a path),
`push-in`, `pull-out` and `depth-parallax` to `drift` (the built camera), loops without a
repeating PowerPoint emphasis to nothing. A built effect gets only the parameters it
declares. Planned "as if every effect existed" (`everyEffect`), the plan is what will be
written once the catalogue is built: the golden storyboard plans and the report's
"later" column use it.

**Tool.**

```bash
node tools/auto-animate.mjs --v2 <id…>                      # these templates
node tools/auto-animate.mjs --v2 --all                      # every template (the gates decide)
node tools/auto-animate.mjs --v2 --family relief-print      # one family, as its effects land
node tools/auto-animate.mjs --v2 --category website,banner  # categories
node tools/auto-animate.mjs --v2 --all --dry-run --report ../tmp/auto-animate/auto-animate-v2.md
```

It edits `animation`, `animations`, `depth`, page `transition`, `advanceAfter` and
`camera`, and the top-level `motion`, in the file's own formatting, validates each
template it changes and leaves invalid ones as they were. `--exclude <list.json>` leaves
templates out. The report (`--report <file>`, kept outside the repository) lists per
category and family the templates animated, the parallax share, the effects written now
and chosen later, and the fallbacks in use.

**Not yet.** The secondary family's lent signature (3.1, rule 4); sweep-follow (captions
on the reveal edge; they follow v1's order); `sync` of a figure with its bar; zoom-through
and match cuts; the showy website pieces (6.4–6.7, batch 3); the meme formats other than
the tier list; ornament assemblies (`fan-reveal` over a fan of shapes, nested ellipses):
v1 keeps accents and borders still, so 8.9's fan waits for a rule that groups them; the
review frames (`--frames`).

Acceptance (`packages/artboard/src/animation/families.test.ts`, `choreograph.test.ts`,
`packages/templates/src/auto-animate-v2.test.ts`): `there are 64 motion families in the
eleven groups of section 3`, `every style resolves to one motion family`, `every effect a
family names is in the catalogue, and plays now or falls back to one that does`,
`auto-animate picks the family of the first non-profession style`, `the humour families
come from their own styles or tags; looks pick print and textile families`, `the gate
gives the same answer for the same template id`, `about 60 % of websites are animated,
and every app, post and logo (7.13)`, `an effect not registered yet plays as its PowerPoint
column's effect`, `the choreographer looks the registry up at run time`, `auto-animate
gives a deck a palette of three to five personality effects`, `the signature is used
only on hero elements`, `no two adjacent pages share a fingerprint`, `auto-animate v2
never animates backgrounds, footers or ornaments`, `a time label sets the page's time`,
`placeholder transitions are replaced and hand-set ones kept`, `auto-animate v2 skips
hand-made animations and replans v1's`, `auto-animate output is identical on two runs`,
the ten storyboards (8.1–8.10, golden plans), `the v2 writer edits motion fields in
place, validates, and writes the same twice`, `at least a third of picture templates use
parallax in each animated category`.

### 7.11 Auto-animate v3: choreography by page, voices, variety (2026-10-22)

**Why.** The owner looked at templates v2 animated and found them all mediocre
(`presentation-harvest-reading-room-g12138`: rise ×27, text-rise ×8, wipe ×6, draw-on ×4;
`presentation-local1000-elbtor-hafen-quartalsbericht-g20649`, ink wash: rise ×92, fade ×21,
draw-on ×18 and not one ink bleed). What went wrong: `rise` carried most elements; the
family's signature appeared on one hero a page (7.7's signature fatigue); every page of a
deck moved alike; nothing surprised. The hand-made reference he likes,
`presentation-tidal-marsh-restoration-report-g2262`, uses few effects but lets the content
lead: a tide line that wipes across every slide at the same height with its label
following, a cross-section revealed left to right with its zone labels appearing along it,
stats and list items stepping in one click each, bars growing row by row, and a different
transition on each slide.

v3 keeps v2's machinery (gates 7.6, families 3.1, v1's units, order and clicks, routes, tier
lists, budgets, the parallax share, camera and depth, video times, the writer) and replaces
how effects are chosen. Where this section and 7.10 differ, this one says what the code
does.

**Voices (data).** Each family has a `voice` in `data/families.json`: pools of effects per
element class, merged over its group's voice and the default voice (`voices.<group>`,
`voices.default`; a family's own pool replaces the group's for that class, and a member style's
own `voice` pool replaces the family's, as `soft-utility-ui`'s cards take the gentle
`squash-pop` (`k` 0.04); test: `a soft-utility-ui deck's cards enter with the gentle squash-pop`,
`packages/artboard/src/animation/choreograph.test.ts`):

| Pool          | For                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------- |
| `hero`        | the page's hero picture (default: the family's `S`)                                          |
| `picture`     | other pictures and picture groups; leads with the family's material or signature reveal      |
| `title`       | titles and display headings                                                                  |
| `text`        | subtitles, body text, list paragraphs                                                        |
| `label`       | short text: eyebrows, labels, dates, attributions, names, stat labels (up to 60 characters)  |
| `quote`       | quotations                                                                                   |
| `card`        | cards, items and groups                                                                      |
| `mark`        | icons, small shapes, timeline nodes, badges                                                  |
| `rule`        | rules and rails                                                                              |
| `figure`      | numbers that count (`count-up`, `odometer`, `flip-board`)                                    |
| `transitions` | the deck's rotation of page transitions (3–5, one character)                                 |
| `section`     | transitions into section and closing pages                                                   |
| `ambient`     | the loop kinds the family allows besides its `L` (`fall-loop`, `twinkle`, `breeze`, `float`) |

A pool entry is an effect spec (an id, or `{ effect, params, split, ms, easing }`; `split`
is `ElementAnimation.split`). **Any id may be listed before it is built:** a pick takes only
the pool's built entries (the registry lookup of 7.10), and only when none is built does it
play the first entry's fallback chain. Effects that land later (the gallery effects:
`ripple-ring`, `quake`, `needle-sweep`, `neon-strike`, `skew-settle`, `deal`, `explode`,
`inscribe`, `pendulum`, `fire-flicker`, `letters-converge`, `slider-reveal`) join by adding
their ids to pools and rows to `data/motion-effects.json`; the next run uses them, nothing
else changes. The test `every family's voice names effects of the catalogue, and each pool
has one that plays now` keeps the data honest.

**Picking and variety.** A pool pick for class `c` on page `i` is entry
`(fnv1a(templateId + ':' + c) + i) mod n` of the built entries, so a deck walks through its
pools page by page: neighbouring pages differ whenever a pool has two entries, and two
templates of one family start at different places. Then:

- **Entrance sets differ.** A page's entrance set is the effects of its title, hero, text
  and cards; when it equals the previous page's, the text and card picks move one step on.
- **Plain cap.** On every page at most 35 % of the entrance effects (auto and click) are
  plain `rise` or `fade` (as written: a fallback to `fade` counts). The excess, largest text
  first, then cards, then pictures, takes the class pool's next entry that is not plain.
  Never-animated roles are not counted; brand, nav, logo, QR code and tables keep `fade` and
  count.
- **Signatures generously.** The hero takes `hero` on every page (a `scene` duration, 1800,
  on cover, section, picture and closing pages; 1200 elsewhere); the family's material
  reveal leads the `picture` and `card` pools of the families that have one and is
  picked on every page (the walk applies to the other pools), so a page shows it on
  several elements; title-signature families (chalk, ink wash, neon, Art Deco)
  write every title and heading with it. At most two generated masks play at once (9.9):
  the planner moves a third to the pool's next entry without a mask instead of letting the
  engine turn it into a wipe.
- **Scripts.** Right-to-left pages and text the segmenter cannot split well never take a
  segmented text effect (`text-rise`, `text-blur`, `text-pop`, `chalk-write`, `decode`,
  `typewriter`, `flip-board`, `odometer`): word order breaks while it plays. They take
  `wipe` from the right, `focus-in` or `fade`. `track-in` only on text of 40 characters or
  fewer; a split `word` only on text of 14 words or fewer (longer text splits by line).

**Choreography per page kind.** Page kinds are 7.10's, with `chart` (a chart is the
largest element), `list` (a content or agenda page whose body is a list of two or more
paragraphs) and `comparison` (also two columns of matching structure). Per kind, for decks
and videos (times are v1's order and delays, then fitted to the budgets of 7.10):

| Kind                 | Choreography                                                                                                                                                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| cover                | Hero `hero` at `scene` (a ground picture: the camera `push-in`, the picture `fade` 1200, the title takes the signature); title `title` split by word, 1000; eyebrow and labels `label`; subtitle `text`; brand last `fade`. An ambient loop (below)                                                    |
| section              | A section number counts (`figure`) or pops by grapheme (`text-pop`); the heading `title` split by grapheme when it has three words or fewer; rules `draw-on` from the centre; the picture `hero` at `scene`; transition from `section`                                                                 |
| stats                | Figures `figure`; four or more figures with the page, rippling from the reading start (`grid-ripple`, 120 a step), two or three on clicks (v1); a bar, rail or ring beside a figure `progress-fill`s with it (same start and duration); labels `label` 300 after their figure; the largest figure 1600 |
| list                 | Title `title`; the list's paragraphs step in on clicks (v1, by paragraph) with `text`; numbers in an agenda `figure`; the picture `picture` first                                                                                                                                                      |
| content, two-content | Title `title`; text `text`; pictures `picture`; cards `card` rippling from the reading start (100 a step)                                                                                                                                                                                              |
| picture              | The camera `push-in`; the picture `hero` at `scene`; its caption `label` after 60 % of it; the title after                                                                                                                                                                                             |
| quote                | The quotation mark (a short text of quote marks, or an ornament) `mark` with `overshoot`; the quote `quote` split by word (by line over 40 words), 1000; the attribution `label` +500; a portrait `iris`                                                                                               |
| timeline             | The rail draws (`route-draw` along it, `draw-on` from the top when upright), then the nodes pop in order as the head passes them (`mark`), their labels `label` 100 after (7.10's routes and v1's rails)                                                                                               |
| chart                | The title, then `chart-grow` 1400, then the legend and notes                                                                                                                                                                                                                                           |
| comparison           | The left side's elements reveal from the left (`wipe`, `diagonal-wipe` or the `card` pool's directional entry), the right side's from the right, on a click in presentations, 600 later elsewhere; matching elements take the same effect                                                              |
| team                 | Portraits `iris` (or `picture`) rippling from the centre of the grid (100 a step), names `label` 150 after their portrait                                                                                                                                                                              |
| closing              | Title `title` split by word; the CTA `scale-in` with `overshoot`, then `underline-draw` once (a second effect, emphasis); contacts `label`; the deck's accent (a stamp); transition from `section`; celebratory tags a `confetti` burst on the title                                                   |

Posts, banners, invitations, cards and announcements use the cover's choreography within
their 2.5 s intro (an invitation's frame `draw-on` first); websites use the pools for their
headings, pictures and cards on scroll reveal and v2's hover and parallax; apps and logos
stay as in 7.10.

**Transitions.** Decks and videos: the cover from black (`fade` 900); a page showing the
picture of the page before `morph`; section and closing pages a `section` pick; other
pages walk the `transitions` rotation (one step per page); a page never repeats the
transition of the page before (it takes the pool's next one); the
`theatrical` look's curtains and the reels' cuts as 7.10; a parallax-set template's push
becomes `parallax-push`. Websites none (except kitsch-web), apps `shared-axis`.

**Ambient loops.** On the pages that may loop (7.10: deck cover, section and closing
pages; every video, story and intro page; animated websites' hero bands), at most three
loops a page and two loop kinds a document:

| When                                                                            | Loop                                                                                |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Tags or name: winter, snow, Christmas                                           | `fall-loop` snow over the ground picture or the largest backdrop (60 % of the page) |
| Spring, blossom, sakura, wedding, Valentine, Mother's Day                       | `fall-loop` petals                                                                  |
| Autumn, harvest, Thanksgiving, maple                                            | `fall-loop` leaves                                                                  |
| Birthday, party, celebration, carnival, graduation, New Year                    | `fall-loop` confetti (slow), and a `confetti` burst on the closing or intro title   |
| Night, stars, Diwali, Eid, Ramadan, Qixi, Christmas, galaxy, `dark-ground` look | `twinkle` on up to three small ornaments (2 % of the page or less)                  |
| A cut-out whose picture's subject is a plant, flower, tree, flag or lantern     | `breeze` (pivot at the bottom; at the top for flags and lanterns)                   |
| The family's `L`                                                                | as 7.10                                                                             |

**Report.** The tool's report adds per category and family the share of plain `rise` and
`fade` among entrance effects and the signature uses per template.

**Tool.** `node tools/auto-animate.mjs --v2 …` runs v3 (the flag keeps its name; v2 is
replaced). `motion.version` is 3; a template with `motion.version` 2 or 3 is the planner's
own work and is replanned. `tools/motion-frames.mjs <id…> --out <dir> [--html]` renders the
review frames: per page a strip of six moments played by the show's own player (the
artboard dev harness's `__playPage`), and the HTML export as one playable page.

Acceptance (`choreograph.test.ts`, `families.test.ts`, `auto-animate-v2.test.ts`):
`every family's voice names effects of the catalogue, and each pool has one that plays now`,
`a pool pick takes a built entry and walks the pool page by page`, `an unbuilt pool entry
joins once the registry has it`, `at most 35 % of a page's entrances are plain rise or fade`,
`no two neighbouring pages share an entrance set`, `the family's signature appears on
several elements of a page`, `ink wash bleeds ink and chalk writes on every page`,
`right-to-left pages take no segmented text effects`, `stats count up together and their
bars fill with them`, `a timeline's nodes pop in order along the rail`, `a deck walks its
transition rotation`, `festive and seasonal templates get an ambient loop`, `v2's work is
replanned`, and the storyboards of section 8 as updated there.

### 7.12 v3 with the gallery effects, batch 3 and batch 4 (2026-10-22)

The effects of 9.12 to 9.14 joined v3's voices (owner's family lists, 2026-10-22). Pool
entries need no code: an id in a pool plays once it is registered (7.11). The rest are
rules: which elements an effect suits, a second effect once a document, loops by subject,
one showpiece loop, the website's scroll and hover pieces and the app's screen changes.
Where this section and 7.11 differ, this one says what the code does.

**Pools** (`data/families.json`; a family's own pool replaces its group's, so it repeats
what it keeps):

| Effect                             | Pool        | Families                                                                                     |
| ---------------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| `radial-stagger`                   | card        | vector-flat, interface-ui, generative, geometric-ornament, professional                      |
| `skew-settle`                      | card        | constructivist, neo-brutal, pop-maximal (7.11), anime-game, comics                           |
| `deal`                             | card        | ephemera, collage-scrapbook (7.11), illuminated, vector-flat                                 |
| `explode`, `callout-draw`          | card        | technical, architecture, vector-3d, natural-history, interface-ui                            |
| `inscribe`                         | title, rule | pen-line, illuminated, technical, cartographic, ink-wash, art-nouveau, dark-gothic           |
| `pendulum` (1600 ms, `period` 800) | mark        | paper-layers, fold-cut, toy-clay, puppet-stage, picture-book                                 |
| `letters-converge`                 | title       | art-deco, pop-maximal (7.11), art-nouveau, photo-editorial, professional                     |
| `neon-strike`                      | title       | digital-neon (7.11), signage, atmosphere; kitsch-web's labels (its titles stay WordArt, 8.4) |
| `needle-sweep`                     | mark        | technical, interface-ui, professional, vector-3d                                             |
| `slider-reveal`                    | picture     | photo-editorial, photo-process, architecture, natural-history, professional                  |
| `row-build`                        | picture     | weave-knit, stitch-textile, pixel-retro, newsprint-xerox                                     |
| `carve`                            | picture     | wood-metal-craft (7.11), ephemera, relief-print, architecture                                |
| `drip`                             | picture     | tile-glass-ceramic, expressive, dark-gothic, oil-paint, neo-brutal                           |
| `build-up`                         | card        | architecture, constructivist, swiss, neo-brutal, toy-clay                                    |
| `film-burn`                        | picture     | photo-film, photo-cinematic, collage-scrapbook (and its transitions); never a cut-out        |
| `axis-morph`                       | title       | swiss, constructivist, neo-brutal, interface-ui                                              |

**What an entry suits** (beyond 7.11's scripts and lengths):

- `radial-stagger`: a group of three or more children; `explode`: a group with two or
  more parts (children that are not lines or text); `callout-draw`: a group with a line
  and a text among its children. `deal` and `inscribe` also suit a lone element (their lone
  forms, 9.13).
- `inscribe`: text, lines, shapes, groups and SVG pictures, never a raster picture.
- `slider-reveal`: a picture over another picture of the same box (within 2 % of the
  page): the "after". When it suits a picture it leads the pool, as a material signature
  does.
- `needle-sweep`: an element named as a needle (`needle`, `pointer`, `hand`, `dial`,
  `gauge`, or the Chinese for a pointer); such an element takes the `mark` pool even when it is long and thin like
  a rule. It is no longer a figure effect: on a number it turned the text about its foot.
- `axis-morph`: text in a hosted family with a `wdth` axis; `from` is the family's
  narrowest width with its lightest hosted weight (`wdth 75, wght 300`).

**The emphasis** (pool `emphasis`): once a document, on its first page (a deck's cover, a
post, an intro, a website's first page), a second effect after its target has landed (80 %
of the target's entrance, as the closing CTA's underline): `quake` (`amount` 8, 1200 ms)
on the title; `ripple-ring` (`rings` 2, 1400 ms) on the CTA, else an icon or a small
mark (2 % of the page or less). The pool walks by the template's id; when the pick has no
target, the other entry. `ripple-ring`: interface-ui, digital-neon, cartographic,
atmosphere, quiet-minimal; `quake`: neo-brutal, comics, meme, cartographic. Not in apps
or logos.

**Loops by subject** (pool `ambient`, on 7.11's loop pages, within its three a page): a
picture whose subject (the image library's) or name speaks of fire (fire, flame, candle,
torch, campfire, bonfire, hearth, forge, ember) takes `fire-flicker`; of a lamp (lamp,
lantern, candle, bulb, chandelier, neon) `lamp-flicker`; one of each a page, fire first.
`fire-flicker`: dark-gothic, atmosphere, wood-metal-craft, illuminated; `lamp-flicker`:
dark-gothic, illuminated, atmosphere, quiet-minimal.

**The showpiece** (pool `ambient`): at most one a document, on its first page, from the
family's showpieces in this order, the first whose gate opens and that has a carrier:

| Showpiece       | Gate (`fnv1a(id + ':' + effect) mod n`) | Carrier                                                                                                                                                                                                                                                                                                     | Families                                                                                                                                                          |
| --------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shader-bg`     | `mod 5 = 0` (a fifth)                   | a shape without a picture fill covering 85 % of the page (websites: the full width of the first band, half a viewport to one and a half tall: a hero, not the whole page); `preset` from the family's list by the id; `colors` the shape's own fill, then the template's palette; `intensity` 0.5, 20000 ms | 9.14's preset table: aurora, mesh-gradient, flow-field, film-grain, liquid-chrome, noise-clouds, sunset-bands, starfield, caustics, plasma-soft by family (below) |
| `infinite-zoom` | `mod 3 = 0`                             | the ground picture (60 % of the page or more) without a loop, 12000 ms; it plays `ken-burns` (catalogue params), never `infinite-zoom`: no picture is marked as nested, and a plain photo's copies read as hard-edged rectangles                                                                            | surreal-dream, generative, photo-aerial, photo-cinematic                                                                                                          |
| `turntable-3d`  | `mod 3 = 0`                             | a cut-out picture, else the hero picture under 60 % of the page                                                                                                                                                                                                                                             | photo-studio, vector-3d, professional                                                                                                                             |
| `mesh-drift`    | `mod 3 = 0`                             | a shape or picture covering 60 % of the page without a loop                                                                                                                                                                                                                                                 | vector-flat, interface-ui, atmosphere, digital-neon                                                                                                               |

Shader presets by family: aurora (atmosphere, photo-aerial, digital-neon, surreal-dream),
mesh-gradient (professional, vector-flat, interface-ui), flow-field (generative,
technical, cartographic, quiet-minimal), film-grain (photo-film, photo-cinematic,
photo-process, newsprint-xerox), liquid-chrome (vector-3d, pop-maximal, digital-neon),
noise-clouds (picture-book, watercolour, atmosphere, impressionist), sunset-bands
(pixel-retro, pop-maximal, art-deco, kitsch-web), starfield (atmosphere, anime-game,
surreal-dream, dark-gothic, picture-book), caustics (photo-editorial, gouache,
quiet-minimal), plasma-soft (pop-maximal, toy-clay, kitsch-web), grid-floor (the synthwave style, 9.38). A shader changes the
page's still look (thumbnails show its still frame), hence a fifth of the templates whose
first page has such a backdrop.

**Websites** (`full`, pool `web`): the scroll and hover pieces of 9.11 where the page has
what they need, each at most once a page unless it says otherwise:

| Piece                          | Where                                                                                                                                                                                                         | Gate        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `scroll-fade`                  | the first band's largest decoration, never content (9.34; `opacity` 0.2, `over` 0.6)                                                                                                                          | `mod 2 = 0` |
| `scroll-value`                 | a figure that would count up (7.11's figures) takes `scroll-value` over its band instead (its reveal a fade), all figures of the page                                                                         | `mod 3 = 0` |
| `sticky-stack`                 | three or more cards of one band in one column (each at least half the page wide, overlapping across)                                                                                                          | always      |
| `h-scroll`                     | an element wider than the page                                                                                                                                                                                | always      |
| `pin-scrub` and `scroll-scrub` | a band with three pictures or more on one box, or two that are not a compare: the band pins (`length` one viewport a picture after the first) and each later picture fades in its slice instead of its reveal | always      |
| `hover-tilt`                   | the large cards (`item`, 9.31) take it instead of `hover-lift`                                                                                                                                                | `mod 2 = 0` |
| `marquee`                      | 6.4's band (a family whose `L` is not the marquee)                                                                                                                                                            | always      |
| `axis-lens`                    | the first band's title in a family with axes (as `axis-morph`), on hover                                                                                                                                      | `mod 2 = 0` |

The pool says which a family uses: by default `scroll-fade`, `scroll-value`,
`sticky-stack`, `h-scroll`, `pin-scrub`; graphic design, digital and animation and moods
add `hover-tilt`; pop-maximal, signage and kitsch-web the `marquee`; swiss,
constructivist, neo-brutal and interface-ui `axis-lens`. `fixed-backdrop` and
`scroll-theme` stay template-set: they need a page built for them (sections without fills
of their own, colours chosen to change). An element with a scroll piece keeps its scroll reveal (but for the pinned pictures and the scroll values above); scroll parallax (7.10) leaves pinned bands and elements with a scroll piece alone.

**Apps** (`subtle`): the first screen fades in (300); a later screen arrives by
`container-transform` (360) when it opens on a large picture (a quarter of the first
viewport or more, its top in the first tenth), by `fade-through` (300) when it is a tab switch
(a `nav` element on the same box as the screen before's, drawn differently: another tab
lit; the same bar as drawn is a step deeper), else by
`shared-axis` (300). `tap-press` (120, on press) goes on every CTA; in interface-ui also on
cards (`item`) and navigation.

Acceptance (`voice.test.ts`): `group effects play only on groups that have their parts`,
`slider-reveal leads on a picture over another of the same box`, `a needle sweeps; a
number never does`, `axis-morph only on a hosted family with the axis, from its narrowest
width`, `the emphasis plays once a document, after its target lands`, `pictures of fire and
lamps flicker`, `one showpiece a document, on its first page, behind the gate`, `a shader
background takes the shape's colours and the template's palette`, `websites take scroll
pieces where the page has what they need`, `app screens arrive by container transform,
fade through or shared axis; CTAs press`.

### 7.13 Every on-screen design moves (2026-10-22)

**Why.** Every document now has an animation switch (never, follow the system's
reduced-motion setting, always), so a viewer who wants stillness gets it whatever the
template does. The owner therefore widened the scope (2026-10-22): every design that can
usefully move on a screen gets motion. Where this section and 7.6, 7.10 to 7.12 differ, this
one says what the code does.

**Gates.** `levelOf` gates only websites now (60 % `full`, the rest `hover`):

| Category                                                                                                                         | Level    | Notes                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| mobile-app                                                                                                                       | `subtle` | every app: Material-quality motion (below)                                                       |
| social-post, banner, invitation, card, announcement, quote, poster, flyer, infographic, photo-collage, youtube-thumbnail         | `intro`  | every design shown on screens; posters and flyers are widely used digitally                      |
| logo                                                                                                                             | `reveal` | every logo                                                                                       |
| resume, business-card, letterhead, doc, worksheet, planner, calendar, newsletter, brochure, menu, certificate, email, whiteboard | `none`   | print and document categories stay still; a page transition or time auto-animate wrote comes off |

`writable-grid` still means no motion; hand-made motion is still never touched.

**Apps: Material-quality motion.** The hand-made app flagships (`APP_FLAGSHIPS` in
`flagship-motion-crafts.test.ts`) are the standard:

- _Arrivals:_ the first screen fades in (300); a later one by `container-transform` (360),
  `fade-through` (300) or `shared-axis` (300), as 7.12 decides.
- _Content on first view:_ each screen's header and blocks `rise` 8 px in 280, 40 ms apart
  (eight at most staggered); the primary button `scale-in` 300; the first screen's largest
  picture its `appS` (450); everything within 600 (4.17). Status bar, tab bar (`nav`) and
  home indicator never enter.
- _Presses:_ `tap-press` (120, trigger `hover`, played on press) on every button (`cta`),
  tab (`nav` of 5 % of the screen or less), card or row (`item`) and every element that
  links somewhere, in every family (7.12 kept cards and tabs to interface-ui).
- _Links:_ a button, card or row without a `link` gets one, in this order: the other screen
  whose title or first heading appears in its text (case and spacing ignored, three
  characters or more); for a card or row, the nearest later screen that arrives by
  `container-transform` (the detail it opens); for a button, the next screen. Else none.
  Links the template has are kept; auto-animate only adds. The plan carries them per page
  (`links`), and the writer writes `link: { page }`.

**Designs shown on screens (`intro`).** One considered entrance sequence on each page, at
most two loops a page (7.11's ambient loops, the family's `L`, the 7.12 subject loops and
showpiece share the two), no clicks (v1 plans clicks only in presentations). The post,
banner, invitation, card and announcement choreographies stay (4.20, 7.11); the new
categories get their own page kinds:

| Category          | Kind          | Choreography                                                                                                                                                                                                                                                                                      | Budget |
| ----------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| poster, flyer     | `poster`      | A hero reveal (the `hero` pool at `scene`, 1800 for a material signature), then a type sequence: the title split by word, then every other text in reading order, each at least 150 after the one before; the CTA `scale-in` and its underline last                                               | 3200   |
| infographic       | `infographic` | The title, then the data and diagrams built top to bottom: charts `chart-grow`, figures count (`figure`) with their bars filling, icons and nodes `mark`, connectors and rules draw (`rule`), routes and rails as 7.10, four or more units rippling; each block at least 150 after the one before | 4500   |
| photo-collage     | `collage`     | The pieces arrive in sequence: the largest with the hero's signature, the others from the `picture` pool, in reading order (top first, then the reading start), 160 apart; the title and text start 200 after the last piece                                                                      | 3200   |
| youtube-thumbnail | `thumbnail`   | The post's choreography, quicker: a thumbnail is glanced at                                                                                                                                                                                                                                       | 2000   |
| quote             | `post`        | The post's choreography; the quotation takes the `quote` pool and its mark and attribution 7.11's quote rules, by role                                                                                                                                                                            | 2500   |

**Still no motion.** Résumés, business cards, letterheads, docs, worksheets, planners,
calendars, newsletters, brochures, menus, certificates, emails and whiteboards are read on
paper or as documents; they stay still. Their templates may still be presented, but
auto-animate plans nothing for them (`skip: 'print-first'`).

**Run.** The catalogue is replanned once, at the end, with
`node tools/auto-animate.mjs --v2 --all`; the dry run prints the templates it would change
per category (`by category: …`).

Acceptance (`scope.test.ts`): `every app, post, poster, infographic,
collage, thumbnail and logo is animated; websites keep their gate`, `print and document
categories stay still`, `app buttons, cards, rows and tabs press in every family`, `app
cards and buttons link to the screen they open`, `app status and tab bars never enter`,
`an intro page has at most two loops and no clicks`, `a poster reveals its hero, then its
type in sequence`, `an infographic builds its data and diagrams in order`, `a collage's
pieces arrive in sequence before its text`.

### 7.14 Layered scenes: depth parallax on slides (2026-10-22)

**Why.** No template used the `depth-parallax` camera: slides got parallax only from the
`parallax-push` transition, websites from `scroll-parallax`. The owner wants real
parallax on slides: layered scenes whose background, subject and foreground move at
different depths. Where this section and 5.1, 7.10 or 7.11 differ, this one says what the
code does.

**A layered scene** (`sceneDepths`, `depth.ts`) is a deck or video page (presentation,
video, mobile-video, social-story) whose top-level elements (the camera moves only those)
hold layers over one another:

- the _backdrop_: the largest picture that is a ground (`deco: ground`), spans the page
  edge to edge in width or height, or covers 40 % of the page or more; not a cut-out, not a
  texture, not rotated (a rotated picture cannot pan inside its frame); and
- over it, later in z-order and lying at least half on it, a front layer: a _cut-out_
  (the image library's), an _inset_ picture (2 % of the page or more, smaller than the
  backdrop), or _text_ (a text, or a group of text without pictures; not footers, page
  numbers or decorations).

A cut-out of 2 % of the page or more over a texture or a plain ground (no backdrop) is a
scene too: the subject floats over a still page. A cut-out covering 60 % of the page or
more is an overlay (doodles, a trail the page's items sit on), not a subject: it makes no
scene and does not move. Pages with neither are not scenes, so a
picture beside its text (a split page) keeps 7.10's camera.

**Depths by role and z-order**, written on the scene's elements (`depth`):

| Layer                                                                                                                                                       | Depth                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| The backdrop                                                                                                                                                | −1; −0.6 under a cut-out that stands on it (5.2's 2.5D)       |
| An inset picture                                                                                                                                            | 0 (the page plane: the backdrop slides behind it)             |
| Text over the backdrop, and a panel it sits on (a plain or `card` shape behind it holding its centre, under 40 % of the page, not a band from edge to edge) | +0.3                                                          |
| A cut-out                                                                                                                                                   | +0.5 over a larger picture holding its centre (2.5D), else +1 |

A cut-out over a picture keeps 5.2's pair (they part by 1.1 % of the page width, so the hole
it leaves in its own photo never shows); one over a still page moves 1 %. Text moves 0.3 %
of the page width (6 px on a 1920 px slide): legible, and never on a far layer (5.1).
Ornaments, solid grounds, bands and scrims stay on the page plane.

**The camera.** `depth-parallax` moves the pictures and every element whose `depth` is
written (9.7 kept text still; written depths now move: only auto-animate's scenes and an
author write them). One camera a page: the scene's camera replaces 7.10's `push-in` or
`drift` on that page; other pages keep theirs. An entrance that clips its picture (`wipe`,
`iris`, a material reveal) composes with the camera's frame cover (9.26), so the hero keeps
its signature.

**Which pages.** One or two a deck: candidates are the scene pages, in presentations only
the camera's pages (cover, section, picture, closing: 5.1), in videos and stories any page.
They rank cover first, then section and picture pages, then closing, then the rest; a
cut-out scene before a text scene within a rank; then by page order. The first is taken,
and a second when the deck has five pages or more and another candidate that is not next
to the first.

**Which decks.** A deck with a candidate gets depth parallax when it has a cut-out scene,
when its family lists parallax (7.6), or when `fnv1a(id + ':depth') mod 4` is not 0 (three
in four of the rest), so at least a third of the decks with picture pages have it in every
deck category (7.6's share counts it), with variety: cut-out, inset and text scenes, by
the seeded camera direction (right or up). The parallax push stays on its own rules.

**Websites.** 7.6's share for websites is counted over every website with pictures, the
`hover` ones included (they never parallax), so the parallax set takes at least 34 % of all
picture websites from the `full` ones.

Acceptance (`choreograph.test.ts`, `scene.test.ts`): `a cut-out over a backdrop is a layered
scene with the 2.5D pair`, `a hero picture with text over it is a scene: the backdrop far,
the text and its panel near`, `an inset picture stays on the page plane while the backdrop
slides`, `a picture beside its text is not a scene`, `a deck takes depth parallax on one or
two scene pages, cover first`, `presentations take it only on camera pages`, `depth
parallax moves text whose depth is written`, `at least a third of picture websites take
scroll parallax`.
