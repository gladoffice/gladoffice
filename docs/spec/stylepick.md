<!-- SPDX-License-Identifier: Apache-2.0 -->

# Stylepick: visual styles for every document and template

Owner decisions, 2026-10-19 and 2026-10-20 (byeskills DECISIONS B42, B43; design talk with
Tom on 2026-10-20). A user picks a visual style when creating a document and can change it
at any time afterwards, with content filled in and own photos placed. A style sets the
colours, fonts, lines, shapes, layout tendency, motion, texture, ornaments, icons, charts
and photo treatment in one step; each of those eleven items can then be tuned on its own.
Every existing template works with every style.

The style catalogue (1,085 styles), palettes, prompt fragments, search keywords and
stimulus records come from byeskills (the byeskills repository).
Its quiz interface does **not** move: the user flow is designed anew here (section 7).
byeskills drops its design module once this ships (section 11).

## 1. Decisions

| Topic            | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Mechanism        | **Role annotation, values rewritten** (not references resolved at render time). Elements keep literal values, so the renderer, every export and PPTX import stay as they are. Content elements take their style role from their existing `role` ([template-semantics.md](template-semantics.md) › Roles); decoration (no `role`) gets a `deco` kind. The document records its style; applying a style writes the style's values into every element by role or deco kind. |
| Layers           | A **style** sets all eleven items at once; **fine-tuning** changes one item. A tuned set can be saved as the user's own style.                                                                                                                                                                                                                                                                                                                                           |
| Items            | Colour, font pairing, lines and borders, shapes and frames, layout, motion, texture, ornaments, icon style, chart style, photo treatment.                                                                                                                                                                                                                                                                                                                                |
| Pictures         | Pictures are chosen **only when a document is created**, ranked by how well subject and style match (section 6). Changing style or template later never changes a picture; the user replaces pictures by hand. Generating a picture with the user's own AI is an extra, not the main path.                                                                                                                                                                               |
| Frames vs photos | Frame shape and border follow the style (they belong to shapes and frames). Colour filters on photos do not, unless the user turns on "Apply the style's colour to photos".                                                                                                                                                                                                                                                                                              |
| Picker           | Recommendations first, search, "more like this", browse by category and facets, and a short "Not sure?" guide. While editing, every style card previews the user's own current page.                                                                                                                                                                                                                                                                                     |
| Taxonomy         | One category tree (two levels, each style in exactly one place) plus facets: era, region, temperament, suitable uses, complexity.                                                                                                                                                                                                                                                                                                                                        |
| Package          | `packages/stylepick` (`@gladoffice/stylepick`): data and pure functions, no editor code. The editor parts live in `packages/artboard`.                                                                                                                                                                                                                                                                                                                                   |

## 2. Order of work

Each step gets its own section in this file (or its own spec) and its own plan before code.

1. **Catalogue and taxonomy** (section 3): import the byeskills data with history; category
   tree, facets and suitable uses for all 1,085 styles; the template style vocabulary
   (`packages/templates/styles/`) is generated from the catalogue.
2. **Item libraries** (section 4): the options of the eleven items and each style's
   defaults.
3. **Style roles and the apply engine** (section 5.1–5.5): the role map, `deco`, custom flags, the
   pure apply function, new line renderers, export fallbacks.
4. **Template annotation** (section 5.6): `deco` on the decoration of all 5,754 templates.
5. **Picker and restyling UI** (section 7).
6. **Image library** (section 6): records for the existing pictures (no new picture
   production) and the ranking; can run in parallel with steps 2–5. Until it lands,
   templates keep their own pictures.
7. **AI** (section 8).

Steps 3–5 make "pick a style when creating, change it any time" usable.

## 3. Catalogue and taxonomy

A style entry extends the byeskills one (`id`, names and summaries in six languages,
temperament on eight axes, tags, prompt, regions, breadth, two stimulus pictures,
keywords in 20 languages) with:

- `category`: `<level-1>/<level-2>` in the category tree.
- Facets: `era` (one or more of: ancient, medieval, 1500–1800, 19th century, 1900s … 2020s,
  timeless), `regions` (ISO codes, grouped into world regions for filtering), the eight
  temperament scores, `uses` (one or more of a fixed list such as business, education,
  children, food and drink, wedding, festival, technology, culture, wellness, fashion,
  real estate, travel, nonprofit, personal, sports), `complexity` (1 minimal … 5 ornate).
- `defaults`: for each of the eleven items, one option id plus two to five alternatives,
  ordered by fit.
- `similar`: the ten nearest styles, computed from category, temperament, palette and
  keywords; used for "more like this" and for picture fallback.

Level 1 of the tree (about ten groups; level 2 about a hundred): **Painting** (East Asian
ink, oil, watercolour and gouache, mural…), **Printmaking** (woodcut, screen print,
etching, risograph…), **Photography** (film, flash, documentary, fashion,
experimental…), **Animation and illustration** (Japanese anime, Western comics, picture
books, flat vector…), **Design movements** (Bauhaus, Swiss, Memphis, Art Nouveau…),
**Digital and internet** (glitch, vaporwave, Y2K, AI aesthetics, memes…), **Crafts and
folk art** (embroidery, weaving, ceramics, paper cutting…, the 260 "world-folk" styles
split by craft and region), **Literature and mood**, **Professions**. The existing 15
families are redistributed.

Production: the tree, facet lists and use list are drafted by the lead agent and checked
by Tom; a script proposes candidates per style from temperament, palette and tags; a model
picks from the candidates for every style; a full scripted check follows; Tom spot-checks.

The template style vocabulary keeps its files and formats (`styles.json` array of
`{id, group, en, zh, byeskills, novelty?}`, `aliases.json`, `i18n/<lang>.json` of
`{id: [label, ...terms]}`; zh-TW generated by `tools/zh-tw.mjs`) but is written by
`bun run stylepick:vocabulary` from `packages/stylepick/data/`: the catalogue (since 2026-10-20 the
only source of style ids: `gladoffice-styles.json` is empty, and `template-id-map.json` records
how the 50 GladOffice-only ids split into 34 looks, 10 aliases and 6 new catalogue styles; looks
moved to the templates' `looks` field, with their old aliases in `look-aliases.json` and their
labels in `look-labels.json`), the 25 per-language label lists
(`names/<lang>.json`, moved verbatim, plus the 28 styles added on 2026-10-19; `names/en.json`,
since 2026-10-28, holds English search terms beyond the name, for the styles that have any;
since 2026-11-10 these are real everyday English aliases for 468 of the 1,106 styles (473 of
1,111 since 2026-11-12), the
names English speakers use for the same style, never its name or keywords again, none where
none is in use; test `English aliases repeat no name or keyword and belong to one style`), the 261
aliases (moved verbatim) plus `post-impressionism` → `postimpressionism` (2026-10-20: the
GladOffice-only id duplicated the catalogue style's English name). The catalogue's own `name.en` and `name.zh` are the vocabulary's labels. New styles
get English names that collide with no existing style name or category id
(case-insensitively), since search matches on them. The category tree never renames the
English names of existing ids: the template search treats style words as hard, keyed on
those names.

**Novelty styles** (owner decisions, 2026-10-29). A catalogue style that is a meme or internet
joke, or crude or a parody on purpose, carries `"novelty": true` in `data/styles.json`. There are 15:
`gaudy-livestream`, `elder-meme`, `cyber-temple`, `ai-brainrot`, `deep-fried`, `rage-comic`,
`round-face-meme`, `stick-figure-comic`, `photo-screen-moire`, `photogrammetry-melt`,
`earnest-bad-drawing`, `paint-program`, `anti-design`, `office-clipart-kitsch`, `caricature`.
Other styles have no such field. The vocabulary build copies it to the row
(`{id, group, en, zh, byeskills, novelty}`). A novelty style is the primary template of a
humorous occasion only (`humorous: true` in the occasion vocabulary, `template-semantics.md`,
Occasions); on every other occasion it can be used only for a secondary template. Elsewhere it is
used like any other style. Ironic, kitsch or uncanny styles (`vaporwave`, `velvet-painting`,
`web1`, `lit-absurdism`, `dreamcore`, `liminal`…) and playful but sincere ones (`rubberhose`,
`tv-cartoon`, `sunday-strip`, `kidcore`, `bold-cartoon`) are not novelty styles: they can be an
occasion's primary when they fit its theme. On the look side, the joke looks
(`joke-certificate`, `joke-flowchart`, `joke-venn`, `popup-ad-parody`) are the equivalent and
follow the same rule. Test: `marks the novelty styles, and only those (owner, 2026-10-29)`
(`packages/stylepick/tests/vocabulary.test.ts`).

**Five more styles and the Masonry layout** (owner, 2026-11-11; Beta). The catalogue grows to
1,111 styles. Each new style states what it is and which neighbour it is not, in its definition
(`How it works`, `Avoid`), keywords and description:

| id                   | English name                | Category                          | Not to be confused with                                                 |
| -------------------- | --------------------------- | --------------------------------- | ----------------------------------------------------------------------- |
| `plush`              | Plush toy                   | crafts-folk/toys-play             | `felt` (needle felt), `clay`, `blind-box`, `crochet`, `knit`, `soft-3d` |
| `liquid-chrome`      | Liquid chrome               | digital-internet/vector-3d        | `y2k` (glossy chrome alone, bubbles, sparkles), `holographic`           |
| `liquid-glass`       | Liquid glass                | graphic-design/interface-styles   | `glassmorphism` (frosted blurred cards), `neumorphism`, `skeuomorphic`  |
| `pop-art`            | Pop art                     | art-movements/pop-to-contemporary | `halftone-pop` (halftone alone), `acrylic-pop`, `us-comic`              |
| `midcentury-graphic` | Mid-century modern graphics | graphic-design/modernist-graphic  | `midcentury-modern-house` (architecture), `atomic`, `swiss`             |

Their everyday names are aliases (`names/en.json`: "plushie", "liquid metal", "Liquid Glass UI",
"Warhol style", "mid-century modern"…). They carry stimulus plans (batch 5, still and scene) with
final picture prompts in `stimuli/plan.json` and no pictures yet: until the owner's pictures are
imported, the picker lists them without pictures (7.1, browse pack `2`), the duel leaves them out,
and their colours come from the definition's swatch. An owner-reviewed search (2026-11-12: a
rule-based shortlist of 432 of 11,688 templates, two independent reviewers, the owner deciding
where they differed) gave `pop-art` one template (a website, beside its `halftone-pop`) and
`plush` one (a presentation); `liquid-chrome`, `liquid-glass`, `midcentury-graphic` and the
look `masonry-layout` have none, and their coverage templates (8.1) come from the samples job. **Masonry** is a layout, not a style: an archetype
with its prompt text in `ai/prompts/<lang>/layout/masonry.md`, the layout
option `masonry` in `data/items/layout.json` (4.2; it leans to the `masonry` archetype in the style
prompts), and the template look `masonry-layout` (group `layout`, template-semantics.md, Styles and
looks) with names in every language in `data/look-labels.json` and `packages/templates/looks/`.

**The Honeycomb layout** (owner, 2026-12-02; Alpha). A fourteenth layout option, made like
Masonry: the archetype `honeycomb` with its prompt text in `ai/prompts/<lang>/layout/honeycomb.md`
(English first; other languages come from Dot, and a missing one falls back to English), and the
option `honeycomb` in `data/items/layout.json` (`{density: 'medium', align: 'center',
whitespace: 0.3, grid: 'strict', pictureShare: 0.6}`, temperament nature +2 and intensity +1,
categories `digital-internet/generative`, `aesthetics-subcultures/punk-futures`,
`professions/tech-industry`), which leans to the `honeycomb` archetype in the style prompts.
Unlike Masonry it can be built by hand and by the AI: the design editors' `arrange` op takes
`layout: 'honeycomb'` (agent-editors.md, Layout helper) and a website exports the hive as a CSS
grid of hexagons (auto-layout.md, Honeycomb). It has no template look yet. Tests:
`fourteen options that pass the checker` (`tests/items-layout.test.ts`).

**The pixel game family** (owner, 2026-11-19; the pixel assets of `svg-asset-library.md` section
15). The existing pixel styles describe a technique (`pixel`, `pixel-8bit`) or a device
(`four-shade-handheld`); two new styles describe the game scene, so templates and search can
name it. The catalogue grows to 1,113 styles:

| id                 | English name       | Category                        | Swatch (palette)                                        | Not to be confused with                                                                                               |
| ------------------ | ------------------ | ------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `pixel-platformer` | Pixel platformer   | animation-comics-games/game-art | `#86CCF5 #43A84B #9C5E36 #C2553D #F2C24A` (`meadow-24`) | `pixel`, `pixel-8bit` (techniques), `casual-game` (smooth 3D)                                                         |
| `pixel-overworld`  | Top-down pixel RPG | animation-comics-games/game-art | `#4F9A48 #E9C47C #4D93D0 #C3473F #3D3654` (`hearth-16`) | `four-shade-handheld` (four greens, screen look), `vga-adventure` (side-on painted backdrops), isometric styles (45°) |

Both are era 1980s–1990s, uses children, technology, personal and sports, family `animation`,
stimulus batch 6 with no pictures yet (the picker lists them without pictures, as above).
`four-shade-handheld` keeps its id and name; its swatch is our own `moss-4` (`#1F2E1B #4D6A39
#97AD60 #DAE4AE`) instead of the classic handheld's four greens, so its own colour
(`from-style:four-shade-handheld`) is built from `moss-4`, and its definition says that the
pixel assets can be switched to this palette. Templates that already use the old colours keep
them. Their names, keywords, descriptions and prompt data in the other languages come from a
translation package. Test: `the pixel game family: two scene styles and the moss-4 swatch
(owner, 2026-11-19)` (`packages/stylepick/tests/vocabulary.test.ts`).

**Thirteen more styles** (owner, 2026-12-02; from the style-library studies). Looks people ask for
by name that no style covered by meaning. The catalogue grows to 1,126 styles:

| id                         | English name             | Category                                   | Family               | Not to be confused with                                                                                             |
| -------------------------- | ------------------------ | ------------------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `korean-minimal`           | Korean minimal           | graphic-design/contemporary-graphic        | `world-contemporary` | `japandi` (wood, low furniture), `dansaekhwa` (painting), `scandi`, `quiet-luxury`                                  |
| `e-ink`                    | E-ink screen             | digital-internet/pixel-retro-computing     | `digital`            | `dither-1bit` (black and white pixels only), `monochrome-ui` (high contrast), `lcd-segment`                         |
| `vhs`                      | VHS home video           | photography/film-analog                    | `photo`              | `analog-horror` (dread), `crt-screen` (the tube), `glitch` (digital errors)                                         |
| `tokyo-night-street`       | Tokyo night street       | aesthetics-subcultures/settings-moods      | `east-asian`         | `hk-neon-signage` (stacked signs over wide streets), `cyberpunk` (sci-fi), `anime-ova-80s`, `neon`                  |
| `terminal-session`         | Terminal session         | digital-internet/pixel-retro-computing     | `digital`            | `ascii` (pictures from characters), `crt-screen`, `dark-tech`, `prof-devtools` (a profession convention)            |
| `marble-gold`              | White marble and gold    | architecture-interiors/interiors-furniture | `design`             | `art-deco` (gold on deep colour), `faux-finish` (painted imitation), `quiet-luxury`, `hollywood-regency`            |
| `kinetic-type`             | Kinetic typography       | graphic-design/contemporary-graphic        | `design`             | `kinetic` (moving sculpture), `swiss`, `hand-lettering`, `glitch`                                                   |
| `soft-utility-ui`          | Soft utility UI          | graphic-design/interface-styles            | `design`             | `neumorphism` (extruded), `bento-grid` (tile mosaic), `glassmorphism`, `material`, `flat-tile-ui`                   |
| `monochrome-ui`            | Monochrome UI            | graphic-design/interface-styles            | `design`             | `dark-tech` (glow), `neo-brutalism` (offset shadows), `e-ink` (low contrast), `swiss`                               |
| `academic-paper`           | Typeset academic paper   | printmaking/print-ephemera                 | `print`              | `prof-research-lab` (a profession convention), `swiss`, `editorial`                                                 |
| `magic-circle`             | Magic circle geometry    | aesthetics-subcultures/dark-gothic         | `genre`              | `witchy` (cosy, no occult symbols), `epic-fantasy`, `art-deco`; never real religious symbols                        |
| `mediterranean-terracotta` | Mediterranean terracotta | aesthetics-subcultures/settings-moods      | `world-contemporary` | `italian-riviera` (pastel, umbrellas), `cycladic-whitewash` (white and blue), `greek-vase`, `boho`                  |
| `cutaway-diorama`          | Cut-away diorama         | digital-internet/vector-3d                 | `digital`            | `isometric` (flat vector, no section), `toy-diorama` (photographed toys), `immersive-3d` (floating island), `voxel` |

Each states the neighbour it is not in its definition (`Avoid`), description and keywords, has
everyday English aliases (`names/en.json`), reviewed defaults for all eleven items
(`data/default-overrides.json`, colour from its swatch) and a motion family, and stimulus batch 7
(still and scene; Dot's STYLES14-P pictures, imported 2026-12-02 on `img2`, with a person picture
for `korean-minimal`, `vhs`, `tokyo-night-street` and `mediterranean-terracotta`).
What a style must never do is worded in its `Avoid` section; the hard rules among
them are also in `data/never.json` (4.5) for the strict ones (`monochrome-ui`, `e-ink`,
`terminal-session`, `soft-utility-ui`, `korean-minimal`, `magic-circle`, `kinetic-type`,
`academic-paper`, `cutaway-diorama`). Fonts follow the definitions: `academic-paper` is serif on
serif (`bodoni-moda-newsreader`), `terminal-session` one monospaced face
(`jetbrains-mono-jetbrains-mono`, added for it; its name is the family's in every language, and
it suits only `digital-internet/pixel-retro-computing`, with no temperament, so it moves no other
style's default). `korean-minimal`'s Avoid wins over its first reviewed shape (owner decisions,
2026-12-02 and 2026-12-04): its default shapes option is `square` (square corners on cards,
pictures and controls, no shadow) instead of `soft`, since the definition ("Keep radii small",
no shadows) also wins over `crisp`'s rounded controls, and its never list has the `shadow` and
`soft-shadow` flags (test `korean-minimal defaults to square shapes: small radii and no shadow
(owner, 2026-12-04)`, `packages/stylepick/tests/items-never.test.ts`). Not added: a product-design marker style (the `marker-sketch` style is to be
widened instead); every other candidate was new by meaning. Their names,
keywords, descriptions and prompt data in the other languages come from a translation package;
their pictures and coverage templates (8.1) from Dot. Test: `thirteen more styles, each with a
family, a category and its swatch (owner, 2026-12-02)` (`packages/stylepick/tests/vocabulary.test.ts`).

**Eight more styles** (decision 2026-12-30). Looks people ask for by name that no style covered by
meaning. The catalogue grows to 1,134 styles:

| id                   | English name             | Category                                      | Family      | Not to be confused with                                                                                                                                                    |
| -------------------- | ------------------------ | --------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `silent-film`        | Silent film              | photography/film-analog                       | `photo`     | `film-noir` (hard shadows, blinds), `photo-daguerreotype` and `photo-tintype` (still plates), `photo-hand-tinted` (several colours), `rubberhose`                          |
| `inflatable-3d`      | Puffy inflatable         | digital-internet/vector-3d                    | `digital`   | `balloon` (long modelling balloons twisted into segments), `soft-3d` (seamless matte volumes), `clay`, `plush` (fur, thread seams), `liquid-chrome` (flowing mirror metal) |
| `embroidered-frieze` | Embroidered story frieze | crafts-folk/embroidery-lace                   | `craft`     | `embroidery` (a motif in a hoop, satin stitch), `lit-chivalric-romance` and `coptic-textile` (woven tapestry), `cross-stitch`                                              |
| `pencil-test`        | Pencil animation test    | animation-comics-games/experimental-animation | `animation` | `storyboard-sketch` (ruled frames, grey marker), `graphite` (tonal shading), `colored-pencil`                                                                              |
| `knolling`           | Knolling flat lay        | photography/light-and-genre                   | `photo`     | `photo-aerial` (long low-sun shadows, places from the air), `photo-typology` (a grid of frontal photographs), `photo-studio`                                               |
| `gyotaku`            | Gyotaku fish print       | printmaking/relief-print                      | `print`     | `nature-print` (leaves and ferns), `ink-wash` (brush strokes), `ukiyo-e` and `woodcut` (carved outlines)                                                                   |
| `microscopy`         | Light microscopy         | photography/scientific-unusual                | `photo`     | `photo-sem` (grey electron relief), `voronoi-cells` and `reaction-diffusion` (generated patterns), `prof-research-lab` (a profession convention)                           |
| `ink-in-water`       | Ink in water             | photography/camera-technique                  | `photo`     | `alcohol-ink` (flat blooms on paper), `ink-blot` (mirrored), `ink-wash`, `watercolor`, `photo-highspeed` (splashes in the air)                                             |

`balloon` is only the craft of twisting modelling balloons, and its Avoid excludes matte
surfaces and foil letters, so it is a different look from `inflatable-3d`, whose marks are
welded seams, pinched folds and a valve. Not added: a double-exposure style, since
`photo-double` (Double exposure) is that look, a silhouette filled with a second photograph on a
pale ground. Their stimulus batch is 8: still and scene in `stimuli/plan.json`, and a person
picture for `silent-film`, `embroidered-frieze` and `pencil-test` (the other five do not draw
people), whose prompts go only into the picture package (the plan has the two themes every style
has). The 19 pictures are Dot's STYLES8P, imported on `img2` on 2026-12-30 (8 still, 8 scene,
3 person). The pictures hold no lettering: title cards, stitched
captions, frame numbers, seals and scale bars belong to the page, not to the picture. They have
the same data as the thirteen: everyday aliases, reviewed defaults for all eleven items, a motion
family, and a never list for `silent-film`, `embroidered-frieze`, `knolling` and `gyotaku` (4.5). Test:
`eight more styles, each with a family, a category and its swatch (2026-12-30)`
(`packages/stylepick/tests/vocabulary.test.ts`).

## 4. Item libraries

Every option has an id, names in the 21 interface languages, the temperament and tags it
suits, and its PPTX fallback. Overview (sizes are first targets):

| Item              | One option holds                                                                                                                                                            | Size                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Colour            | Values for the colour roles (ground, surface, text, muted text, primary, accent, accent 2, line), light and dark sets                                                       | 408 palettes from byeskills, 24 vivid ones and 3 greys, plus colours taken from the style's pictures |
| Font pairing      | Heading, body and accent family and weights; a family per script (Latin, Cyrillic, Greek, Arabic, Hebrew, Devanagari, Thai, CJK) from `packages/fonts`                      | about 300                                                                                            |
| Lines and borders | Pattern, width rhythm, caps; for drawn kinds the wobble, pressure and texture parameters (hand-drawn, yarn, stitch, chalk, woodcut, brush, crayon, double, dotted, dashed…) | about 40                                                                                             |
| Shapes and frames | Corner radius, shadow, outline, picture mask and border                                                                                                                     | about 30                                                                                             |
| Layout            | Density, alignment, whitespace ratio, grid tendency; descriptive values, never moves elements by itself                                                                     | about 12                                                                                             |
| Motion            | Entrance, emphasis and page transition sets, with a reduced-motion version                                                                                                  | about 15                                                                                             |
| Texture           | Page grounds such as paper, cloth, grain, halftone, with strength                                                                                                           | about 30                                                                                             |
| Ornaments         | Sets of corner pieces, dividers, stickers and borders, each piece tagged by kind                                                                                            | about 60 sets                                                                                        |
| Icon style        | Rendering parameters for the existing icon set: line, solid, duotone, hand-drawn…                                                                                           | about 8                                                                                              |
| Chart style       | Colour use, line weight, grid, labels                                                                                                                                       | about 10                                                                                             |
| Photo treatment   | Filter and tint for photos (masks and borders come from shapes and frames)                                                                                                  | about 30                                                                                             |

### 4.1 Option files

`packages/stylepick/data/items/<item>.json`, one file per item, an array of options:

```ts
interface ItemOption<V> {
  id: string
  name: Record<string, string> // interface languages; zh-TW generated
  suits: { temperament?: Partial<Record<Axis, number>>; categories?: string[]; avoid?: string[] } // -2…2; level-1 or level-2 ids it suits / stays away from
  values: V // per item, below
}
```

`data/items/version.json` holds the data version written into `ArtboardDocument.style.version`;
it rises whenever option values change. Values use colour roles (`ground`, `surface`, `text`,
`muted`, `primary`, `accent`, `accent2`, `line`) instead of colours wherever an item colours
something, so every item follows the chosen colour option.

### 4.2 Values per item

Field names refer to `packages/artboard/src/types.ts`.

- **Colour**: `{ light: Roles; dark: Roles }`, every role a hex colour. From the 408
  byeskills palettes (`ground`, `panel` → `surface`, `text`, `primary`, `secondary` →
  `accent`; `muted`, `line`, `accent2` and the dark set derived with the OKLCH helpers of
  `src/core/palette.ts`), plus one generated option per style (`from-style:<style id>`,
  `colourFromDefinition`) taken from the `swatch:` of its definition (else its stimuli
  palettes): lightest → ground, darkest → text, the most chromatic colour readable at 3:1 →
  primary, the other chromatic colours kept pure as accents; the dark ground is a dark
  chromatic colour the swatch names (ukiyo-e's Prussian blue; at least L 0.22), else L 0.3 at
  the primary's hue. Written to `data/items/style-colours.json` by
  `tools/items/build-colour.ts`; the validator checks every style has one and every id in
  `defaults.json` exists. Text on ground at least 4.5:1, muted text at least 3:1. Some roles
  are tuned by hand (2026-12-02), kept as the generator's input (`HAND_TUNED` in
  `tools/lib/colour.ts`) so a rerun of `build-colour.ts` keeps them: the dark sets of
  `monochrome-ui` (a black ground, white as the main colour for inverted blocks with black
  labels, two distinct greys) and `e-ink` (a dark warm grey ground with low-contrast pale grey
  text, the main colour a mid grey that carries white labels at 4.5:1), `soft-utility-ui`'s
  white cards (light surface), and the pale tinted light grounds, surfaces, muted text and lines
  of `ascii`, `wireframe`, `rave-flyer`, `led-matrix`, `cassette-futurism` and `net-art` (their
  swatches lead with a saturated screen green or amber); since 2026-12-30 also the dark grounds of
  `embroidered-frieze`, `pencil-test`, `knolling` and `gyotaku` (a dark blue of their own wool, pencil,
  steel or ink instead of the deep red the rule makes), the sepia main colour of `silent-film`, and
  the accents of `inflatable-3d`, `embroidered-frieze` and `knolling` that were too pale for a chart
  (below, Chart style). Test: `a rerun of the generator writes
the committed palettes, hand-tuned roles included` (`packages/stylepick/tests/items-colour.test.ts`).
- **Font pairing**: `{ heading, body, accent? }`, each `{ family, weight }`, plus
  `scripts: Record<Script, { heading, body }>` for zh-Hans, zh-Hant, ja, ko, arabic,
  hebrew, devanagari, thai, cyrillic, greek. Every family exists in `packages/fonts` with the
  subset its script needs. Built from the twelve byeskills voices (Latin and CJK families),
  the catalogue categories and the CJK style classes (`cjkStyles.ts`), proposed by script
  and reviewed by a model. A mono-on-mono pairing keeps its Japanese fixed-width too:
  `jetbrains-mono-jetbrains-mono` (terminal-session, beige-electronics, e-ink) sets `ja` in BIZ
  UDGothic, so space-padded output keeps its columns (2026-12-07; test: `terminal-session
writes Japanese in a fixed-width face, so padded columns line up`).
- **Lines and borders**: `{ strokeKind?, strokeStyle, strokeCompound?, strokeParams?,
width: { divider, border, ornamentLine, connector }, caps, role, glow? }`, written to lines
  and shape outlines by `deco` kind (§5.7 fields). `caps` (butt, round, square) goes to
  shape outlines' `strokeCap` (butt → `flat`); lines have no cap field (their `LineCap` is
  arrowheads), so there it is advisory. `fillSketch?` (a hand-drawn fill style:
  `hachure`, `cross-hatch`, `zigzag`, `dots`) fills accent shapes by hand (5.8.5); only
  `sketchy` names one (`hachure`), so the doodle and marker-sketch styles default to it and
  every other option leaves accent fills solid.
- **Shapes and frames**: `{ radius?, shadow?, glow?, outline?: { width, role }, mask,
imageBorder?: { width, role, alpha?, bottom? } }`, `shadow` as `{ x, y, blur, role, alpha, inner? }`,
  `outline` with `style?` and `alpha?`, `glow` as `{ role, size }`; every option carries `radius`; `radius` as a fraction of the shorter side (written as `adjust.adj`
  on rounded rectangles and `radius` on images), `mask` one of the 19 `MASKS` or `none`. Starts from the nine byeskills shapes.
  **Per-element radius** (owner request, 2026-12-02): an optional `radii?: Partial<Record<'card' |
'button' | 'input' | 'image' | 'badge', number>>`, each a fraction of the shorter side (0–0.5,
  0.5 is a pill or a circle), gives one kind of element its own corner: square cards with pill
  buttons, Bauhaus round medallions, Swiss square everything. A role it leaves out takes
  `radius` (cards, pictures, as before `radii` existed) or, for buttons and badges, the
  template's own corners, which the plate remembers (5.8.5); `input` has no canvas element and reaches only the DESIGN.md and tokens
  (8.1). The engine writes it (5.8.4 Frame, 5.8.5 card and plates). Seeded on seven options
  (below); the validator checks every value is in 0–0.5 and every key a role.

  | Option           | `radii`                                     | Reads as                                         |
  | ---------------- | ------------------------------------------- | ------------------------------------------------ |
  | `square`         | button 0, input 0, badge 0                  | Swiss: square everything                         |
  | `square-outline` | button 0, input 0, badge 0                  | the same, outlined (De Stijl, pop art)           |
  | `brutal`         | button 0, input 0, badge 0                  | square controls under the hard shadow            |
  | `hard-offset`    | button 0, input 0, badge 0                  | the same                                         |
  | `crisp`          | button 0.5, input 0.12, badge 0.5           | near-square cards with pill buttons              |
  | `pill`           | card 0.06, button 0.5, input 0.5, badge 0.5 | pill controls, cards no longer stadiums          |
  | `circle-frame`   | card 0, button 0.5, input 0.5, badge 0.5    | Bauhaus medallions: round pictures, square cards |

  Styles pointed at these by `data/default-overrides.json` (2026-12-02): `bauhaus`,
  `memphis` → `circle-frame`; `constructivism` → `hard-offset`; with the styles whose
  reviewed or scored default already is one of them (`de-stijl`, `pop-art` on
  `square-outline`; `swiss`, `jp-modernist`, `neo-geo`, `brutalist`, `editorial`,
  `minimalism`, `flat-tile-ui`, `lit-modernism` on `square`; `neo-brutalism` on `brutal`;
  `prof-saas` on `crisp`) that makes fifteen. `soft-large-faint` (2026-12-07) has
  `soft-large`'s corners under a 5 % shadow, for `soft-utility-ui`, whose definition asks for a
  2 to 6 % card shadow; it has no suits, so only that style's override chooses it (test:
  `soft-utility-ui's cards take a 2 to 6 % shadow, and no other style's shadow moves`). The data version (`version.json`) is 3 since the shadow and terminal-session's Japanese face
  (2026-12-07). Which other styles should
  move to one of these options is bulk work for Codex (the `shapes` entry of
  `default-overrides.json`, `{ to, why }`).

- **Layout**: `{ density: 'sparse' | 'medium' | 'dense'; align: 'left' | 'center' | 'mixed';
whitespace: number; grid: 'strict' | 'loose' | 'free'; pictureShare: number }`. It never
  moves elements. The values and the package's standalone layout scorer remain in
  stylepick; the gallery does not use them to rank templates or build per-template features.
- **Motion**: `{ entrance: { heading, text, picture, other }, duration: { heading, text,
picture, other } (ms), stagger, emphasis?,
transition: PageTransition, reduced }`, effects from `AnimationEffect`, `reduced` the same
  shape with fades only. From the five byeskills motion personalities, about three
  intensities each. An optional `states?: { hover?: Partial<StateLook>; press?:
Partial<StateLook> }` tunes how buttons, cards and pictures answer the pointer in a web
  export (5.8.8, Interaction states); what it leaves out comes from the option's family. An
  optional `easing: 'steps(n)'` makes every entrance move in n held steps instead of the
  effect's own easing: `stop-motion` and `stop-motion-type` have `steps(4)`, as the stop-motion
  personality says, so e-ink's stepped alternatives never fade smoothly (test: `stop-motion
options enter in four visible steps, never a smooth fade (e-ink)`,
  `packages/stylepick/tests/engine-motion.test.ts`).
- **Texture**: `{ kind, scale, strength, role }` or none. Tiles are generated by stylepick as
  SVG or PNG data in the colour of `role` (no tint field is needed) and written to the
  page's `deco: 'texture'` element; kinds include paper, grain, halftone, linen, kraft,
  risograph dots and others. A tile repeats its marks one tile away on every side, so it
  is seamless. (The editors' procedural fill textures, editors/design-formatting.md, Shades and procedural
  textures, are separate: bitmaps made for one fill, not colour-role grounds.)
- **Ornaments**: `{ pieces: { corner?, divider?, sticker?, edge?, frame? } }`, each piece
  either `{ shape, role }` (an artboard shape id in a colour role) or `{ svg, aspect }`: plain
  vector SVG (allowlisted elements, no handlers or external references) whose colours are
  `var(--role-<role>)`. Sources, in this order: the existing templates'
  ornaments (elements with `deco: 'ornament'` and an `ornamentKind`, vector only, grouped by
  the templates' styles); geometric sets drawn in code (lines, dots, fans, frets); and, for
  style groups the first two leave without a fitting set, a moderate number of sets made by
  Dot (Tom, 2026-10-20) as vector SVG with role colours, all five kinds per set where the
  style has them, reviewed one by one as the stimuli were. A set can lack a kind;
  `applyStyle` then hides that ornament (§5.3).
- **Icon style**: `{ library, weight, role, accentRole? }`. Today icons are Lucide outlines
  only (`GeneratedIcon` with `strokeWidth`), so line weights (thin, regular, bold) and colour
  role are possible now; filled and duotone icons need a second library with those variants
  and new `GeneratedIcon` fields (contract addendum).
- **Chart style**: `{ seriesRoles, lineWidth, barRadius, gridlines, gridRole, fontRole,
fontSize, dataLabels, marker }`. `ChartData` today has `palette`, per-series colours,
  `fontFamily`, `color`, `gridlines` and `dataLabels`; line width, bar radius, gridline
  colour, font size and marker need new fields (contract addendum). In a style added since
  2026-12-30 every series colour reaches 3:1 on the light and on the dark page (WCAG's figure for
  graphics), so its default chart style never uses `line` as a series role. Older styles are not
  yet held to it. Test: `every series colour of … reaches 3:1 on its light and dark page`
  (`packages/stylepick/tests/engine-icons-charts.test.ts`).
- **Photo treatment**: `{ filters?: ImageFilters; recolor?: 'duotone-from-palette' |
ImageRecolor }`, applied only with `photoColour`; `frame-only` has neither. Picture masks
  and borders are not here: they come from Shapes and frames and always apply.

### 4.3 Defaults for every style

For each style and item, options are scored (`src/items/score.ts`): the cosine of the
option's `suits.temperament` and the style's temperament, damped for suits shorter than
about three firm axes; +1 when the style's level-2 category is in `suits.categories`, +0.5
for its level-1; an option with categories that match neither loses 0.5 (a sibling level-2
is a miss too: pixel lines are not for flat vector), so themed options stay with their themes;
an option that lists the style's category under `avoid` loses 1. Colour options also
score by closeness to the style's definition swatch (the `swatch:` line of
`ai/prompts/en/style/<id>.md`; else its stimulus swatches), and the style's own palette
(`from-style:<id>`) is always the default colour. The best option is the default and the
next three are the alternatives; ties break by a hash of style and option id, so the result
is the same every run. No option is the default of more than a quarter of the styles (the
styles that lose least move to their next choice). The byeskills font compatibility table
is not used (only 12 of 300 pairings map to a byeskills voice). A model reviews the defaults
of the most used styles (by template `styles` counts); its expectations become tests
(`tests/items-defaults.test.ts`), and Tom spot-checks a sample. Where the scoring misses a
style's definition, `data/default-overrides.json` names the right option per style and item
with a reason (a Codex audit against the definition, phase 1: 50 iconic styles); the builder
puts it first, the scored list follows, and the quarter cap does not apply to it.

### 4.4 Review sheets

Each library comes with a generated review sheet (one HTML page): every option drawn on a
small specimen in a few styles, so Tom judges lines, textures, ornaments, shapes, icons,
charts and colour as pictures, not as JSON.

### 4.5 Never lists (owner decision, 2026-12-02)

Some styles have hard rules: Bauhaus has no shadows and no green, Swiss no hexagons, neo-brutalism
no frosted glass. `data/never.json` holds them, one record per style, beside the style records
(a sibling file, so the 1,113 records and their tools stay as they are):

```ts
interface StyleNever {
  shapes?: string[]
  lines?: string[]
  texture?: string[]
  ornaments?: string[]
  colour?: string[]
  fonts?: string[]
  icons?: string[]
  charts?: string[]
  photos?: string[]
  motion?: string[]
  layout?: string[] // option ids of that item the style never uses
  hues?: Hue[] // colour families never used for primary, accent or accent 2
  flags?: ('gradient' | 'shadow' | 'soft-shadow' | 'glow')[]
  maxRadius?: number // corner radius, a fraction of the shorter side (as shapes' `radius`)
}
type Hue = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'pink'
```

- **Flags** cover what option ids do not: `gradient` (a gradient fill), `shadow` (any shadow),
  `soft-shadow` (a shadow with blur; hard offset shadows stay allowed), `glow`. An option
  breaks a flag by its values: a shapes option with a shadow or glow, a lines option with a glow,
  a shapes option whose card or picture corner is over `maxRadius` (cards: `radii.card ??
radius`; pictures: `radii.image ?? radius` without a mask or under `rounded-rect`, and under a
  corner mask the mask's own corner, `MASK_CORNERS` in `style-never.ts`, the table the `style`
  check reads too: `pill` and `arch` 0.5, `squircle` 0.22; any other mask is a shape, not a
  corner, and a circle is not a rounded corner: on `circle-frame` the 0.5 is the circle itself;
  coordinator decision, 2026-12-02; retro review the same day: a circle option's card radius
  counts like any card's). The never sentences say so: "Rounded corners on cards and pictures",
  "Card and picture corners rounded more than N % of the shorter side". Controls (buttons, badges, inputs) keep their own
  `radii` and `maxRadius` does not limit them: the owner gave Bauhaus `circle-frame` with its
  pill controls (default-overrides.json, 2026-12-02), and `design_check`'s `style` check leaves
  button and badge plates out the same way, reading them with the same `platesOf` (5.8.5), so a
  small decoration inside a button is counted. A colour option breaks `hues` when its primary,
  accent or accent 2 (light or dark set) is in one of those families. Hue families are the HSL hue of a colour
  that is not neutral (`hueFamily`, `packages/artboard/src/agent/style-never.ts`; the same
  function the `style` check of `design_check` uses).
- **Who gets a list.** Only styles with clear hard rules, about 200: art movements
  (`art-movements/early-modernism`, `geometric-abstraction`, `postwar-abstraction`,
  `pop-to-contemporary`), the graphic-design levels (`interface-styles`, `modernist-graphic`,
  `postmodern-graphic`, `ornate-to-deco`, `contemporary-graphic`), `digital-internet/vector-3d`,
  `internet-aesthetics` and `pixel-retro-computing`, `architecture-interiors/modern-architecture`,
  `drawing/technical-drawing`, `aesthetics-subcultures/punk-futures` (steampunk, cyberpunk,
  clockpunk), `printmaking/*` and single styles with a strict technique elsewhere (marker sketch in
  `drawing/line-drawing`). Loose styles (most folk, photo,
  literature, profession and painting styles) keep no list; a style without a record is
  allowed everything. 163 styles have a list (2026-12-02: a seed of 66 movement and interface
  styles, then 84 drafted for the families above, then nine of the thirteen of 3, Thirteen more styles, and four of its Eight more styles);
  the styles of those families left empty have no sure hard rule. A style whose list rules out
  every hue (`monochrome-ui`, `e-ink`) takes the three greys of the colour library as its
  alternatives (`neutral-silver`, `neutral-graphite`, `neutral-stone`; 2026-12-31): the palettes
  from byeskills all have a hue in some role. The greys are given role by role in
  `build-colour.ts`, and are an alternative of these styles only, since for the others they
  would push out palettes that fit better; the picker's full list has them for every style
  (test: `a grey palette is grey in every role of both sets`). No style offers another style's own palette: `design_check` reads the document's
  style from its `from-style:` colour, so a borrowed palette would check it against the wrong
  never list. Test: `no style offers another style's own palette; a style that never uses a
hue offers the greys` (`packages/stylepick/tests/items-defaults.test.ts`). `e-ink` never
  moves smoothly (no fades, slides or springs); where it must move, as in a video, its
  alternatives are the stepped `stop-motion` and `stop-motion-type` (test: `e-ink changes in
steps: its video moves in stop motion, never with smooth slides`, `tests/prompt-video.test.ts`).
  A corner cap limits cards and pictures, never controls (coordinator decision, 2026-12-03,
  with fix/retro-stylepick); control shape is curated per style instead: every capped style
  but Bauhaus (round medallions with pill controls, owner, 2026-12-02) lists the pill-control
  shapes `crisp` and `circle-frame` among its never shapes, since no capped definition asks for
  pill buttons. Constructivism lists only `crisp`: its photos are cut into circles, a picture
  mask its prompt must not forbid; `circle-frame` stays out of its choices by ranking, which the
  test guards (coordinator, 2026-12-03). Tests: `only bauhaus offers pill-control shapes among
the styles with a corner cap` (`tests/items-never.test.ts`) and `no style's prompt asks for a
shape its never list forbids` (`tests/prompt-never.test.ts`).
- **Defaults never break it.** `build-defaults` drops every option a style's list rules out
  before ranking, so neither the default nor an alternative (`data/defaults.json`) uses one; a
  reviewed override that names one is a test failure. The validator checks that every listed
  style and option id exists. Acceptance (`tests/items-never.test.ts`): `no style's defaults or
offered options use a never item or flag`, `never lists name known styles and options`,
  `an empty or missing never list allows everything`, `never flags read the option values`.
- **The app.** The static data has `never.json` (the listed styles' records); the engine's
  `styleRules(style)` returns the record and the style's own option per item (its bucket), for
  `design_check`'s `style` check (agent-editors.md, Design critic).

## 5. Documents

### 5.1 Records

- `ArtboardDocument.style`: the style id, the option id of each item (tuned values
  included) and the data version, so older documents keep their values after the catalogue
  changes. No `style` means "As designed": the template's own values. A template's
  `styles` and `looks` fields (ids for search and the gallery's filters,
  template-semantics.md › Styles and looks) are a different thing and never change when a
  style is applied.
- Content elements already carry `role` (template-semantics.md › Roles). Their style role
  is derived by a fixed map in `packages/stylepick`, for example title, subtitle, eyebrow,
  heading → heading text; body, list, caption, blank → body text; quote → quote; stat → number;
  label, stat-label, date, price → label; cta → button; picture → frame; icon → icon;
  chart, table → chart (logo, video and qr are never styled, §5.8.1). No second content annotation is added.
- Decoration elements (no `role`) get `deco`, one of: ground, accent, card, divider,
  border, ornament-line, connector, ornament, texture, drawing (part of an illustration, never restyled). An element with `deco` is still
  decoration for keeping content (applying another template replaces it).
- `custom`: the properties the user set by hand. Only user edits add it; templates never
  carry it (the validator rejects it).

Elements with neither `role` nor `deco` are never changed by a style.

### 5.2 Custom properties

Setting a property in a panel adds it to `custom`; applying design items skips it. "Reset
design" clears `custom` for the selection and re-applies the recorded items.

### 5.3 Applying a style

`applyStyle(doc, style, options) → doc` in `packages/stylepick`, pure and deterministic,
one undo step in the editor:

1. Write colour, font, line, shape, icon and chart values by style role and deco kind.
2. Ornaments: replace each ornament with the piece of the same kind from the new style's
   set, in the same box; hide it when the set has no such kind.
3. Texture: set the page ground texture.
4. Motion: replace entrance, emphasis and transition effects with the new set; animations
   the user set by hand are custom and stay.
5. Text that no longer fits after a font change shrinks with the existing fit logic
   (`packages/artboard/src/keep/fit.ts`).
6. Pictures keep their source. Frames take the new mask and border; photo filters change
   only with the option above.
7. Decks: the colour and font items are also written to `doc.theme` (colour roles to the
   theme slots dk1, lt1, dk2, lt2, accent1–6, hyperlink; heading and body fonts to the
   major and minor fonts), so PPTX export carries a real theme
   (`packages/pptx-artboard/src/theme.ts`). The existing Themes (editors/design-formatting.md › Themes) and
   Design's Recolor become presets on this path (a colour and font option each), not a
   second engine; `applyTheme` keeps working for documents without `style`.

### 5.4 New line kinds

Drawn lines (hand-drawn, yarn, stitch, chalk, woodcut, brush, crayon) are generated from
their parameters with a fixed seed per element, so the same document renders the same
every time. They extend the stroke fields of shapes and lines (`packages/artboard/src/types.ts`,
`packages/templates/scripts/validate-core.mjs`), the renderer and the PDF, SVG, HTML and
PPTX exports; SVG, PDF, HTML and images draw them as they are, PPTX gets a freeform shape
or a picture. TASTE.md §12 and AUTHORING.md › Lines, edges and depth then point to these
kinds instead of path-drawn workarounds.

### 5.5 Changing layout

"Change layout" opens the editor's template library and reuses keeping content
(`packages/artboard/src/keep/`, template-semantics.md › Keeping content). Today a picture
keeps its source and crop focus but its zoom (`cropScale`) is reset, and the user's own
element animations and photo filters and recolour are not carried over. Carrying them over
is specified in template-semantics.md › Keeping content, with its acceptance tests there.

### 5.6 Templates, imports and old documents

Step 4 annotates decoration only: every element without `role` in the 5,754 templates
gets a `deco` kind, inferred by a script from type, size and position and reviewed by a
model where unsure. The validator rule that requires `deco` on decoration is switched on
only once every template is annotated, in the same commit that updates AUTHORING.md, the
template-making instructions and the Dot handoff, because new templates keep arriving.
PPTX imports and older documents get `role` (existing `tools/infer-roles.mjs` logic) and
`deco` from the same inference when opened; an element the inference is unsure about gets
neither and is left alone.

### 5.7 Contract

Agreed 2026-10-20 between the stylepick side (catalogue, item libraries, the pure engine)
and the artboard and templates side (fields, renderer, exports, keeping content, template
annotation, picker UI).

**Package direction.** `@gladoffice/stylepick` imports `@gladoffice/artboard` for types
and pure, DOM-free modules, only via `@gladoffice/artboard/model` (§5.8); artboard never imports stylepick. `apps/web` passes a lazily loaded `stylepick`
service through `EditorContext`, as it passes the template library, so neither the initial
JavaScript nor the gallery index grows.

**Fields** (`packages/artboard/src/types.ts`):

```ts
export type DecoKind =
  | 'ground' | 'accent' | 'card' | 'divider' | 'border'
  | 'ornament-line' | 'connector' | 'ornament' | 'texture' | 'drawing'
export type StyleItem =
  | 'colour' | 'fonts' | 'lines' | 'shapes' | 'layout' | 'motion'
  | 'texture' | 'ornaments' | 'icons' | 'charts' | 'photos'

// every element
deco?: DecoKind
ornamentKind?: 'corner' | 'divider' | 'sticker' | 'edge' | 'frame' // only with deco: 'ornament'
custom?: string[] // top-level properties set by hand ('fill', 'stroke', 'strokeWidth',
// 'fontFamily', 'color', 'animation', 'filter', 'radius', 'shadow'…); 'runs' for text runs

// shapes and lines
strokeKind?: StrokeKind // the 7 drawn kinds plus the 16 layered kinds (LAYERED_STROKE_KINDS, editors/design-formatting.md › Drawn and compound lines)
strokeParams?: { wobble: number; pressure: number; grain: number; taper: number; segment: number } // 0–1 each
strokeCompound?: 'dbl' | 'thickThin' | 'thinThick' | 'tri' // now on lines too

// ArtboardDocument
style?: { id: string; items: Record<StyleItem, string>; version: number; photoColour?: boolean }
```

- `deco: 'border'` and `'divider'` are plain strokes styled by the lines item;
  `ornamentKind: 'frame'` and `'divider'` are pieces of the ornament set (pictures or
  paths), swapped like for like. The validator rejects `ornamentKind` without
  `deco: 'ornament'` and `custom` in templates.
- Texture is a full-bleed element with `deco: 'texture'` at the bottom of the page;
  `applyStyle` adds, replaces or removes that one element per page. No new page field.
- Drawn lines: dash patterns stay in `strokeStyle`; the seed is a hash of the element id
  and is never stored. Yarn reads its twist from `grain` and `wobble`; `taper` serves
  brush, woodcut and crayon; `segment` is the stitch length relative to the width
  (0 = continuous).
- Addendum for step 2 (agreed 2026-10-20):
  - `GeneratedIcon` gains `library?: 'lucide' | 'phosphor'` (absent = Lucide), `weight?:
'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone'`, `accent?: string` and
    `viewBox?: string` (absent = `'0 0 24 24'`); `strokeWidth` applies to Lucide only. The
    main colour is `currentColor`; the duotone layer is marked `data-accent` and is filled
    with `accent`, or with `color` at 0.2 opacity when `accent` is absent. Phosphor loads as a
    lazy chunk per weight, never in the initial JavaScript; its MIT notice goes to NOTICE.md.
    A Lucide ↔ Phosphor name map lives in stylepick; an icon without a match keeps its
    current icon.
  - `ChartData` gains `lineWidth?` (px; line, scatter and radar series), `barRadius?`
    (fraction of bar width; dropped in PPTX), `gridColor?` (only with `gridlines`),
    `fontSize?` (px at the chart's own size, before any scaling) and `marker?: 'none' |
'circle' | 'square' | 'diamond'` (line, scatter, radar). PPTX: `lineWidth` → `a:ln w`,
    `marker` → `c:marker`, `gridColor` → the major gridlines' `spPr`, `fontSize` → `txPr`.

**Stylepick API** (pure, no DOM):

```ts
styleRoleOf(el: CanvasElement): StyleRole | DecoKind | null // fixed map from role, else deco, else null
resolveStyle(id: string, items?: Partial<Record<StyleItem, string>>): ResolvedStyle
applyStyle(
  doc: ArtboardDocument,
  style: ResolvedStyle,
  options?: { photoColour?: boolean; pages?: number[] },
): { doc: ArtboardDocument; refit: string[]; reicon: string[] }
```

`applyStyle` never mutates its input, skips properties in `custom`, writes `doc.design`
and, for decks, `doc.theme`; `refit` lists text elements whose font or size changed and
`reicon` icon elements whose library or weight changed. The editor runs `keep/fit.ts` on
`refit`, regenerates the markup of `reicon` after loading the icon set, and commits
everything as one undo step. stylepick carries no icon SVG data.
`inferDeco` (with `ornamentKind`) lives on the templates side (`packages/templates/tools`)
and in artboard for imports.

### 5.8 Apply engine (step 3)

Code in `packages/stylepick/src/engine/`, exported from a second entry point
`@gladoffice/stylepick/engine` that `apps/web` imports lazily. The entry is code only (≤ 42 KB gzip,
checked; 40 KB until 2026-11-06, owner decision): the style data reaches the app as static files (5.8.11). It imports artboard types and
pure, DOM-free artboard modules only via `@gladoffice/artboard/model`, never by deep path (constants
such as `NEUTRAL_FILTERS`, `LOOK_KEYS`, `LUCIDE_STROKE`, `DRAWN_FOOTPRINT`, and the text-copy helper of
`keep/`, all exported there); artboard never imports stylepick (this replaces §5.7's "types only"). No DOM, `Math.random`, `Date`, `uid()`.

#### 5.8.1 Style roles

`type StyleRole = 'heading' | 'body' | 'quote' | 'number' | 'label' | 'button' | 'frame' | 'icon' | 'chart'`.
`styleRoleOf(el)`: `el.role`, else a text box's `placeholder` (body2 → body, heading2 → heading), else
its `footer` (`number` → page-number, `date` → date, `text` → footer), mapped by the table; else
`el.deco`; else `null`. The table also fixes each text role's font slot, weight and colour (5.8.4).
_J_ = judgement call, settled by this table; `logo`, `video` and `qr` are null (a logo is the client's
mark, media has no mask fields, a QR code in style colours may stop scanning), which corrects §5.1. A test asserts its keys equal `ELEMENT_ROLES`.

| `role` (`roles.ts`)                                                            | StyleRole            | Font slot            | Weight     | Colour                  |
| ------------------------------------------------------------------------------ | -------------------- | -------------------- | ---------- | ----------------------- |
| `title`, `heading`, `brand` _J_                                                | heading              | heading              | item       | text                    |
| `subtitle` _J_                                                                 | heading              | heading              | kept       | muted                   |
| `name` _J_                                                                     | heading              | heading              | kept       | text                    |
| `eyebrow` _J_                                                                  | heading              | body                 | kept       | primary                 |
| `body`, `list`, `contact` _J_, `location` _J_, `nav` _J_, `lead`               | body                 | body                 | kept       | text                    |
| `caption`, `attribution` _J_, `footer` _J_, `role-title` _J_, `blank`, `legal` | body                 | body                 | kept       | muted                   |
| `quote`                                                                        | quote                | accent, else heading | the face's | text                    |
| `stat`                                                                         | number               | heading              | item       | primary                 |
| `label`, `date`, `time` _J_, `price` _J_, `tag`, `author`                      | label                | body                 | kept       | text                    |
| `stat-label`, `page-number` _J_                                                | label                | body                 | kept       | muted                   |
| `cta`                                                                          | button               | body                 | kept       | on-accent, else primary |
| `picture` · `icon` · `chart`, `table`                                          | frame · icon · chart |                      |            |                         |
| `logo`, `video`, `qr`, `collection`, `item`, `section`                         | null                 |                      |            |                         |

"item" = the weight of the font item's slot; "kept" = `fontWeight` is never written (bold labels
stay bold, and no weight depends on an earlier style). A quote takes the accent face's weight, or
without an accent the heading face's ("kept" would let an earlier style's accent weight survive);
in other scripts it takes the script's heading family and its weight is never written.

**Text reads on what it lies on** (owner decision, 2026-11-15; the Cape Town trail poster's
eyebrow, `primary` on the dark ground, read at 3.0:1 under 1,125 of the 1,543 colour options):
an option's `muted`, `primary`, `accent` and `accent2` are also fill colours and are promised
only 3:1 on the ground (4.2, WCAG's figure for large text and graphics), so a small text in one
of them can fall below AA. The colour a text takes from its row's role (and the colour of its
coloured runs) is measured against the opaque colour behind it as the contrast check of 5.10
reads it, after the shapes under it are written; below 4.5:1 (3:1 for large text, its size as
WCAG reads it, `wcagScale`, 5.10) it is moved in lightness, hue kept, until it reads
(`ensureContrast`). The role's own colour, and every fill in it, stay. On an accent (on-accent)
and over a picture the rules of 5.8.2 apply instead. It reads only roles and geometry, so the
round trip (5.8.12) holds. Acceptance (`engine-text-contrast.test.ts`): `every colour option's
text roles read on their grounds`.

#### 5.8.2 Conventions

- **Colour** `c(role)`: the role's hex in the page's set (5.8.3), lowercase. If the replaced value has
  alpha < 1 (`#rgba`, `#rrggbbaa`, `rgba()`) the alpha is kept (`#rrggbbaa`); `transparent`, `none`
  stay. Item fields with an `alpha` (shadow, outline, imageBorder) use that alpha.
- **Fills** with role R: solid → `c(R)`; `GradientFill` keeps type, angle and offsets, even stops R,
  odd stops its pair (ground↔surface, primary↔accent, text↔muted, accent2↔primary, line↔muted);
  `fillPattern` → `fg: c(R)`, `bg: c('ground')`; `fillImage` untouched. Writing `stroke` deletes
  `strokeGradient`.
- **Absent** item fields mean "none" (the property is deleted), never "keep". Every shapes option
  carries `radius` (mask options 0), so §4.2's "no `radius`: keep the element's own" is dropped.
- **custom**: property `p` is skipped when `el.custom` has `p` (`LOOK_KEYS`, `utils/custom.ts`);
  `'runs'` guards run formatting, `'animation'`/`'animations'` motion, page `'transition'` the
  transition. `custom` is never changed. An ornament or texture with any `custom` is left alone.
- **Traversal**: `doc.pages` (or `options.pages`), then `doc.masters[].page` (not with `pages`);
  array order, groups depth-first. A group with a `role` or no `deco` is not written; its children
  are visited by their own role or deco. A group with `deco` K is one piece: `ornament` swaps it whole
  (5.8.6); any other K writes each descendant shape and line as K.
- **Backdrop** of a text or table: in paint order with absolute boxes (group offsets added, rotation
  ignored), the topmost earlier visible element containing its centre that has role `picture` or
  `deco: 'accent'`; ornaments, textures and drawings are skipped (a style adds, hides or swaps them).
  Over a picture its base colour keeps the template's light or dark text in the new style:
  the new `text` of the set that colour stands for (rule 1 of 5.8.3 against the `text` roles, else
  luminance ≥ 0.179 → the dark set's text); runs, bullets and `transparent` stay (the template
  chose light or dark text for the photo, the engine cannot see it). A text with a quarter of its
  box or more outside that picture also lies on the ground: when the photo's colour reads there
  below 4.5:1 (3:1 for large text, 5.10) it takes `c('text')` instead (2026-11-15: the Forward
  poster's wide title box, its centre just on the photo, went light on a light ground). Acceptance
  (`engine-stacks.test.ts`): `a text reaching well past the photo onto the ground reads on the
ground`. Over an accent it takes **on-accent**: whichever of `c('ground')`, `c('text')` contrasts
  more with `c('primary')`, or with the colour that accent was written with (5.8.5). Both read only roles, decos and geometry, which the engine never changes.

#### 5.8.3 Light and dark

Per page. The page's **ground**: the fill of its bottom-most top-level `deco: 'ground'` shape covering
≥ 97 % of it with alpha ≥ 0.5 (a scrim shows the background through), else `page.background`
(gradient: first stop). (1) If it equals the `light.ground` or `dark.ground` of the previous colour
option (`doc.design.items.colour`, passed as `previousColour`; case and alpha ignored), that set, then of the new option (a page
restyled alone with `pages` already carries it); (2) else `dark` below relative luminance 0.179 (white
and black contrast equally), else `light`.

**Panels** (Tom, 2026-10-20): a `deco: 'card'` element, or a `deco: 'ground'` shape not covering the
page, takes its own set from its colour before any write (a group card: its first shape's), by the
same rules against `surface` (card) or `ground`; with alpha < 0.5 it takes the set of what it lies on.
The panel, and every element whose backdrop (5.8.2, cards count) is that panel, is written with the
panel's set; everything else with the page's. A light panel on a dark slide stays light, a dark band
on a light page dark.
Per page keeps a template's rhythm (dark title slides, light content). Rule 1 keeps it stable: 11
`from-style` light sets have a ground darker than 0.179 (`from-style:ascii` 0.08) and would flip on
the next restyle. The deck theme uses the set most pages use (ties: light).

#### 5.8.4 Write map: content

**Text** (StyleRole heading, body, quote, number, label, button). Slot F per element: the text's
dominant script by letter count (Hangul → `ko`; any kana → `ja`; Han → `zh-Hans`; Arabic, Hebrew,
Devanagari, Thai, Cyrillic, Greek → their key; Latin, none, tie → the Latin pair; Latin letters
are not counted when the text has a Han, kana or Hangul letter, since CJK faces carry Latin and
Latin faces no CJK) picks
`fonts.scripts[s]`; `accent` has no script variants (the script's heading is used).

Writes `fontFamily` = F.family; `fontWeight` = F.weight where the table says "item"; `color` = the
table's colour (or the backdrop rule); `bulletColor` = `c('primary')` when present. Runs, unless
`'runs'`: a run with `color` → `c('primary')` (`c('accent')` when the base is primary); a run with
`fontFamily` → `fonts.accent.family` (Latin), else the script's other slot family (body for a
heading-face text, heading otherwise), so it never equals the base and the editor's run normalising
keeps it; overrides are rewritten, never added
or dropped. Never written: size, line height, spacing, transform, `backgroundColor`, `strokeColor`,
`shadow`, other run fields. `refit` = texts whose base or run family or weight changed.

**Text copies**: a role-less text that the artboard text-copy helper (`keep/`) finds to be an offset
shadow or outline copy of a roled text takes its original's written `fontFamily` and `fontWeight` (and
runs' families), and is in `refit` with it; its own `color`, `strokeColor` and fills are never written.

**Table**: `fontFamily` = body family, `color` = `c('text')`, `borderColor` = `c('line')`; cells with
plain-colour `fill` → `c('surface')`; gradient fills stay unchanged. Cell border colours → `c('line')`;
cell runs as text runs. `look`, `styleId`, region toggles and `pptxStyle` untouched.

Acceptance: `restyles plain-colour table cells and preserves gradient fills` (`engine-text.test.ts`).

**Frame** (`type: 'image'`): shapes always, photos only with photoColour = `options.photoColour ??
doc.design?.photoColour ?? false`. `src`, crop and flips are never written. A full-bleed picture (its
absolute box covers ≥ 80 % of the page) is a background, not a framed photo: `mask` and the border,
`shadow` and `glow` are deleted and `radius` is 0; only the photo treatment applies.

| Property                     | Value                                                                                                                                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mask`, `radius`             | `none`, `rounded-rect` → `mask` deleted, `radius` = round((`radii.image` ?? `radius`) × shorter side); `circle` → `radius: 'circle'`, `mask` deleted; other `MASKS` id → `mask` = id, `radius: 0`; `radius` absent → the element's own |
| `borderColor`, `borderWidth` | `imageBorder` → `c(role)` at its alpha, `width`; absent → both deleted                                                                                                                                                                 |
| `shadow` · `glow`            | `{x, y, blur, color: c(role) at alpha, inner?}` · `{color: c(role), size}`; absent → deleted                                                                                                                                           |
| `filters` (photoColour)      | `{...NEUTRAL_FILTERS, ...photos.filters}`                                                                                                                                                                                              |
| `recolor` (photoColour)      | `duotone-from-palette {dark, light}` → `{kind: 'duotone', colors: [c(dark), c(light)]}`; other values as given; absent → deleted                                                                                                       |

**Icon** (`generated.kind === 'icon'`; others untouched): `generated.library`, `weight` (both explicit),
`color` = `c(role)`, `accent` = `c(accentRole)` or deleted, `strokeWidth` = `LUCIDE_STROKE[weight]`
(`icons/library.ts`). Names via `data/items/icon-names.json`, always through the canonical pair (a
name already in the target library is first mapped through the other); no match: library and name
kept. `reicon` = icons whose `generated` changed; the editor reloads markup when name, library or
weight changed, then rebuilds `src` (`refreshGenerated`).

**Chart** (n = `seriesRoles.length`): `series[i].color` = `c(seriesRoles[i % n])`; pie, doughnut:
`series[0].pointColors[j]` = `c(seriesRoles[j % n])` for every category; other types: each non-null
`pointColors[j]` → `c(seriesRoles[(i + 1) % n])`; `fontFamily` = body family; `color` = `c(fontRole)`;
`gridlines`; `gridColor` = `c(gridRole)` with gridlines, else deleted; `lineWidth`, `barRadius`,
`fontSize`, `dataLabels`, `marker` as given; `background` when present → `c('surface')`. `palette`,
`style`, `title`, `legend` and data untouched.

#### 5.8.5 Write map: decoration

L = the lines option, `w(k)` = `L.width.divider | border | ornamentLine | connector`. Stroke set S(k):
`stroke` = `c(L.role)`, `strokeWidth` = `w(k)`, `strokeStyle`, `strokeCompound`, `strokeKind`,
`strokeParams` (absent → deleted). `w(k)` is the visual band width, in px at a 1,000 px wide page:
the written width is `w(k)` × max(1, `doc.width` / 1000) (the page width, whatever the orientation; the
templates' own rules follow width more than the shorter side), before the drawn floor below; with a `strokeKind` the written
`strokeWidth` = max(1.6, `w(k)` / `DRAWN_FOOTPRINT[strokeKind]`) (a darning or zipper divider stays
the band the option meant, and never drops below the width where drawn lines lose their layers). It
depends only on the item, never on the element's old width, so the round trip holds. `L.caps` →
`strokeCap` on shape outlines (butt → `flat`); lines have no cap field and `L.glow` no target: advisory.

| deco            | `shape`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `line`                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `ground`        | fill `ground`; `page.background` → `ground` on every styled page                                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                                         |
| `accent`        | fill `primary`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `stroke` = `c('primary')`                                 |
| `card`          | fill `surface`; on `rect`/`rounded-rect`: R = `radii.card` ?? `radius`; R > 0 → `shapeId: 'rounded-rect'`, `adjust.adj` = round(R × 100000), max 50000; 0 → `rect`, `adjust` deleted; absent → untouched; `shadow`, `glow` as frames; `outline` → `stroke` `c(role)` at alpha, `strokeWidth`, `strokeStyle` = `outline.style ?? L.strokeStyle`, `strokeCompound` and drawn fields from L; none → `strokeWidth: 0`, `stroke`, `strokeStyle`, `strokeCap`, `strokeCompound` and drawn fields deleted | —                                                         |
| `divider`       | filled bar: fill `L.role`; outlined: S(divider)                                                                                                                                                                                                                                                                                                                                                                                                                                                    | S(divider)                                                |
| `border`        | S(border), fill untouched                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | S(border)                                                 |
| `ornament-line` | S(ornament-line), fill untouched                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | S(ornament-line)                                          |
| `connector`     | filled (arrow, chevron): fill; outlined: S(connector); colour `muted` when `L.role` is `line` _J_                                                                                                                                                                                                                                                                                                                                                                                                  | S(connector), same colour; caps and `connector` untouched |

**Hand-drawn accent fills** (B4, 2026-12-02): an `accent` shape also gets `fillSketch` =
`{ style: L.fillSketch }` when the lines option names one, and loses it (deleted) when it does
not, unless the user set it (`fillSketch` is a look key, 5.2). Only the style is written; angle,
gap, width and roughness are the defaults (editors/design-formatting.md, Hand-drawn fills). It
depends only on the item, so the round trip holds. Acceptance (`engine-deco.test.ts`): `the
sketchy lines option fills accent shapes with hachure and another option removes it`.

`drawing` (part of an illustration: chart strokes, icon strokes, seams drawn as lines): never written,
neither stroke kind nor colour, so a style never restyles half a drawing. Other element types with
these kinds are untouched. Ornaments: 5.8.6; texture: 5.8.7.

**Button and badge plates** (per-element radius, 2026-12-02; review fixes the same day): a
group is a button when its one text is a `cta`, a badge when it is a `tag`, everything else in
it is a shape or a generated icon, and it is control-sized: at most four times as tall as that
text's box and at most 96 px tall (`plateKind`). Four boxes because a normal 56–78 px button is
3–4 times its 18–22 px label (three boxes missed 1,370 of them); the 96 px cap because the
label factor alone lets a full-width web bar with one cta through: the 100–210 px bars and
panels are over the cap, the 1,240 × 96 bars with a 22 px label over four boxes, while a
slide's large button (620 × 96, label 44) is still one. A card or panel holding a cta link
among other texts, or much taller than it, is no button (the first rule, any group with a cta or
tag text and a plate, matched 573 large groups, taller than 120 px or over 60,000 px², in 210
templates, which became stadiums). Its plate is a `ground`, `accent` or `card` shape among the group's own children
that is a `rect`, `rounded-rect` or `pill`, with no `adjust` but `adj`, covering at least 80 %
of the group's box (the part of the box it lies over, not its own area: a plate as large as the
button but pushed aside is none). `plateKind` and `platesOf` live in
`packages/artboard/src/agent/plates.ts`, shared with `design_check`'s `style` check (4.5).

Before any write the plate remembers the template's corners once, `plateCorners: { shapeId,
adj? }`, as drawn (`adj` clamped to 0–50000, as the renderer clamps it) (artboard `ShapeElement`, an app field of the `.glad` file, read back only with one of
the three shape ids and `adj` 0–50000; owned by the shapes item); later styles never overwrite
it. A document styled before this change has no `plateCorners`: its plates record the
corners they have when the next style is applied (an earlier style's, not the template's),
and keep those from then on. After the deco writes, with `radii.button` (or `radii.badge`) R: R > 0 →
`shapeId: 'rounded-rect'`, `adjust.adj` = round(R × 100000), max 50000 (0.5 is the pill); 0 →
`rect`, `adjust` deleted. Without R the plate gets its remembered corners back (a card plate's
card corners give way to them). So a style without its own button corners leaves the
template's buttons as designed, and the result never depends on an earlier style (5.8.12).
Corners set by hand (`adjust` in `custom`, 5.2) stay on a plate or a card, shape id included,
since a new shape id would hide them. Only geometry, roles and the remembered corners are read.
Acceptance (`engine-radii.test.ts`): `a plate keeps corners set by hand, remembers them as
drawn, and must lie over the group`,
`a card takes radii.card over radius`, `a picture takes radii.image over radius`, `a button
plate takes radii.button and a badge plate radii.badge`, `a plate without radii keeps the
template corners`, `a card holding a cta link is no button`, `a button up to four label boxes
and 96 px tall is a button`, `a bar over 96 px or four label boxes is no button`, `round trip:
a square option then another equals the other directly`, `applyItems with shapes writes the
plate's corners and nothing else`; `gladoffice-file.test.ts`: `a plate's template corners
survive saving, and malformed ones are dropped`. A scan of all 12,275 templates (2026-12-02,
the review fixes): it counts groups (pages and masters, nested groups too) whose one text is a
cta or tag, with only shapes and icons beside it, and a plate as above. There are 13,544 in
2,891 templates; `plateKind` takes 13,403 of them in 2,855 templates (three label boxes took
12,033 in 2,528) and leaves 141: 76 over 96 px (100–410 px bars and panels) and 65 over four
label boxes (mostly 1,240 × 96 web bars with a 22 px label). Of the first rule's 573 large
groups, the 104 still taken are one-cta bars at most 96 px tall, wide enough to pass 60,000
px²; no card or panel is among them. 71 of the buttons are 900 px or wider, 17 of them
82–96 px tall: full-width cta bars (one cta filling the plate), which restyle as wide buttons.

**Accent on accent** (2026-11-15; the motion round's trials found a poster's mountains vanishing
into their sky, both `accent`): an accent shape whose backdrop (5.8.2) is an accent shape of
another colour in the template stays apart from it. It takes the first of `primary`, `accent`,
`accent2`, `surface`, `ground`, `text` (in its set) whose colour reaches 3:1 (WCAG's for
graphics) against every accent shape painted before it that its box overlaps (as just written;
a mountain over a far one and the sky); when none does, the one whose least contrast with them
is highest. An accent on an accent of the same colour takes that accent's new colour (a gradient: in every stop, each keeping its alpha). Only
whether it and its backdrop differ is read from the colours, the rest is geometry, so the round
trip (5.9) holds. A text on an accent reads against the colour
that accent was written with (on-accent: whichever of `c('ground')`, `c('text')` contrasts more
with it). A whole picture made of shapes is still a `drawing`; this keeps chips, badges and
bands that sit on an accent visible. Acceptance (`engine-stacks.test.ts`): `an accent on an
accent of another colour stays apart from it`, `text on a shifted accent reads on its colour`.

**Shader backgrounds** (2026-11-15; the Forward poster's subtitle became unreadable on a
`shader-bg` that kept the template's red): a written shape's `shader-bg` loop (motion.md 9.14)
is part of its fill, since it is drawn over the fill and is what the text really lies on. Its
`colors` follow the fill: the colour that was the shape's fill becomes the new fill, every
other colour the fill's pair (a ground's `surface`, a card's `ground`; any other shape: the new
fill again), both of which the set's text reads on. Only the colours change (`preset`, `speed`,
`intensity` and `still` are kept), wherever the loop is still there after the write (a full
style, which owns motion, drops it unless the user set it by hand, 5.8.8). The rule is
artboard's `shaderColours` (`animation/shader-fill.ts`), which the light and dark swap uses too
(editors/design-styles.md, Light and dark colours). Acceptance
(`engine-stacks.test.ts`): `a shader background takes the colours of its fill`.

#### 5.8.6 Ornaments

An element or group with `deco: 'ornament'` and `ornamentKind` k (no kind: untouched) is **replaced**
by a new element keeping only the base: `id`, `x`, `y`, `width`, `height`, `rotation`, `opacity`,
`locked`, `master`, `name`, `link`, `animation`, `animations`, `deco`, `ornamentKind`. P =
`ornaments.pieces[k]`:

- `{shape, role}` → `{type: 'shape', shapeId: shape, fill: c(role), strokeWidth: 0}`, stretched to the box.
- `{svg, aspect}` → `{type: 'image', src, naturalAspect: width / height, cropX: 0.5, cropY: 0.5,
cropScale: 1, radius: 0, flipH, flipV, filters: NEUTRAL_FILTERS}`; `src` =
  `data:image/svg+xml;charset=utf-8,` + `encodeURIComponent(svg)` after each `var(--role-x)` becomes
  `c(x)` and the root gets `width`/`height` = the box (0.01 px). The box never changes; the fit is
  inside the SVG. Corner, divider, sticker: contained and centred (SVG's default `xMidYMid meet`; a
  piece's own `preserveAspectRatio` wins). Edge: repeated along the long side, one short side high, as
  one `<use href="#edge">` per piece (not a `<pattern>`: WebKit rasterises a pattern tile once and
  reuses it at every scale), turned 90° when piece and box differ in orientation. Frame: stretched _J_.
- Corners are drawn for the top-left (data convention): `rotation: 0`, `flipH` = centre right of the
  page centre, `flipV` = below it (absolute coordinates). Other kinds (and the blank) keep a flip only when it is true.
- P absent → the canonical blank `{type: 'shape', shapeId: 'rect', fill: 'transparent', strokeWidth:
0, hidden: true}`. With P present `hidden` is deleted, so a later style with the kind brings it back.

#### 5.8.7 Texture

On each styled page (not masters) every top-level `deco: 'texture'` element is removed (unless one
has `custom`: then the page is left as it is). With `kind !== 'none'`, one element is inserted at
index i = the number of leading top-level `deco: 'ground'` elements:

```ts
{ id: sampleId(texture, `${page.id}-texture`), type: 'shape', deco: 'texture', shapeId: 'rect', x: 0, y: 0,
  width: doc.width, height: page.height ?? doc.height, rotation: 0, opacity: 1, locked: true,
  fill: 'transparent', strokeWidth: 0, fillImage: { src, mode: 'tile', tile } }
```

`{src, tile}` = `textureTile(values, c(values.role), seed)` (`src/items/texture.ts`), seed = FNV-1a of
the option id. The fixed id and index make the result independent of what the page had. It is a
sample's id ([template-semantics.md](template-semantics.md), Samples), as are the ids of the
ornament boxes of 5.8.13: the texture is the style's, and another template takes it away.

#### 5.8.8 Motion

Part: heading ← heading, number, quote; text ← body, label, button; picture ← frame; other ← icon,
chart and every deco but `ground`, `texture` (those animate never) and `drawing` (never written, motion included). Only top-level elements animate (a group takes the part
of its first descendant that has one); every visited element's `animation`/`animations` is owned.

- Reading order: by (y, x), ties by index. Each element whose part's `entrance` is non-null gets
  `{effect: entrance[part], duration: duration[part], delay: k ? stagger : 0, trigger: 'auto',
order: k}`, k its rank (an element with custom `animation` keeps its rank and its value).
- `emphasis` non-null: button and number elements get `animations = [{effect: emphasis, duration:
duration.text, delay: 0, trigger: 'auto', order: N + j}]` (N entrances, j their rank); else deleted.
- Every other visited element (nested, ground, texture, a hidden ornament blank, null entrance):
  both deleted. Media
  (`video`, with play and pause effects) is never visited.
- `page.transition` = `transition`, or deleted; unless page `custom` has `'transition'`. `reduced` is
  not written (no field; the player drops all animation under `prefers-reduced-motion`).

**Interaction states** (owner request, 2026-12-02). How a web export's buttons, cards
and pictures answer hover and press is written as numbers into `doc.design.states` whenever
the motion or the shapes item is written (`applyStyle`, `applyItems` with either, Start
blank): `{ hover: StateLook, press: StateLook }`, `StateLook = { tint, lift, shadow,
duration, easing }` (artboard `types.ts`): `tint` the share of white or black a button's fill
takes (0–0.4), `lift` px a card or picture rises (negative: sinks; a negative press lift sinks
buttons too),
`shadow` the blur in px of the soft shadow a lifted card or picture casts (0: none),
`duration` ms, `easing` a CSS timing function. `statesOf(motionId, motion, shapes)`
(`src/engine/states.ts`): the motion option's family (its id up to the family name; an
unknown or absent motion is `smooth`, the export's defaults) gives every number, the option's
own `states` overrides them, then the shapes item adds depth: a soft drop shadow (blur > 0,
not inner) makes the hover shadow its blur × 1.5 (at most 48) while the hover lifts; a hard
offset shadow (blur 0, not inner) makes the press sink by its `|y|` (the element presses into
its shadow; a shadow cast upwards never makes a press rise).

| Family        | Hover tint · lift · shadow · ms · easing            | Press tint · lift · ms · easing                 |
| ------------- | --------------------------------------------------- | ----------------------------------------------- |
| `none`        | 0.1 · 2 · 0 · 120 · `ease-out`                      | 0.18 · 0 · 80 · `ease-out`                      |
| `calm`        | 0.08 · 2 · 0 · 240 · `cubic-bezier(.25,.1,.25,1)`   | 0.14 · 0 · 120 · `ease-out`                     |
| `smooth`      | 0.12 · 3 · 0 · 200 · `cubic-bezier(.2,.7,.3,1)`     | 0.2 · 1 · 100 · `ease-out`                      |
| `spring`      | 0.14 · 5 · 0 · 260 · `cubic-bezier(.34,1.56,.64,1)` | 0.22 · −1 · 90 · `cubic-bezier(.34,1.56,.64,1)` |
| `stop-motion` | 0.16 · 3 · 0 · 160 · `steps(2,end)`                 | 0.24 · −1 · 80 · `steps(1,end)`                 |
| `showcase`    | 0.12 · 6 · 0 · 320 · `cubic-bezier(.16,1,.3,1)`     | 0.2 · 2 · 140 · `cubic-bezier(.16,1,.3,1)`      |
| `editorial`   | 0.08 · 0 · 0 · 180 · `ease-out`                     | 0.14 · 0 · 100 · `ease-out`                     |
| `cinematic`   | 0.1 · 2 · 0 · 400 · `cubic-bezier(.4,0,.2,1)`       | 0.16 · 0 · 160 · `cubic-bezier(.4,0,.2,1)`      |

The press `shadow` is 0. The export reads them (editors/website-app.md, Semantic boxes and
links) and keeps its reduced-motion and `never` rules: nothing moves and every change is at
once. A document with no `states` (As designed) keeps the export's defaults, the `smooth` row.
Acceptance (`engine-states.test.ts`): `a motion family gives the hover and press numbers`, `an
option's own states override its family`, `a soft shadow deepens the hover and a hard shadow
sinks the press`, `a hard shadow cast upwards still sinks the press`, `applyItems with motion
or shapes records the states`, `applyItems with
colour alone keeps them`.

#### 5.8.9 Decks

For `doc.kind === 'deck'`, `doc.theme` = `{ name: style name.en, colors, fonts: { major: heading
family, minor: body family } }` (Latin; `writeTheme` keeps East Asian fonts), lowercase hex, theme set;
`applyTheme` is not called. In a dark set dk1 is light; PowerPoint draws text in dk1 on lt1, so it reads.

| dk1  | lt1    | dk2   | lt2     | accent1 | accent2 | accent3 | accent4–6 _J_                                       | hlink   | folHlink |
| ---- | ------ | ----- | ------- | ------- | ------- | ------- | --------------------------------------------------- | ------- | -------- |
| text | ground | muted | surface | primary | accent  | accent2 | primary, accent, accent2 40 % toward ground (OKLCH) | primary | accent   |

#### 5.8.10 Record, pages, custom

- `doc.design` = `{items, version}`: the style's design items, plus `photoColour: true` only when on.
- `options.pages` (0-based, out of range ignored): only those pages' elements, backgrounds, textures
  and transitions; masters skipped; the record (`doc.design`) and the deck theme still written.
- `structuredClone(doc)` first; the input is never mutated; properties are deleted, never `undefined`.

#### 5.8.11 resolveStyle and the static data

`ResolvedStyle = { id, name, version, items: Record<StyleItem, string>, values: { colour, fonts, lines,
shapes, layout, motion, texture, ornaments, icons, charts, photos } }`, typed by `src/items/` (the
missing value types are added as the data has them: shapes `shadow` is `{x, y, blur, role, alpha,
inner?}`, not a `Shadow`; `outline` has `style?`, `alpha?`; `imageBorder` `alpha?`, `bottom?`; shapes
`glow` `{role, size}`; lines `glow?: boolean`; icons `accentRole?`; §4.2 is corrected to match).
Option id per item: `items[item]`, else `data/defaults.json[id][item][0]`; looked up in
`data/items/<item>.json` (colour: `colour.json`, then `style-colours.json`); `version` from
`version.json`. Throws `Error` naming the id for an unknown style (unless `items` names all eleven),
item key or option. `resolveStyle` reads the full item data and lives in `src/engine/resolve.ts`,
for tools and tests only; the entry never imports it.

`bun tools/engine/build-static.ts` writes what the app fetches, under a hash of all of it (new data
never meets an old cache; `version.json` stays the record's version):
`dist/static/<hash>/option/<item>/<id>.json` (`{ id, values }`; `:` in an id becomes `~`), the
picker, brief and prompt files, `dist/static/files.txt`, and `src/engine/data-hash.ts` (a test fails
until it is rebuilt). The template site serves them at `templates/stylepick/`.

**Whole styles retired (2026-10-21).** The entry exports `applyItems`, `designOf`, `DESIGN_ITEMS`,
`DATA_HASH`, `optionPath`, `styleRoleOf` and their types (`ColourValues`, `OptionFile`, …). The app
fetches the chosen options and, when the document records a colour, that option, which it passes as
`applyItems(…, { previousColour })` for rule 1 of 5.8.3. There are no whole-style files
(`style/<id>.json`; the `style/<NN>.json` buckets of 5.8.13 hold option ids only, for Start
blank) and no `composeStyle`:

- `applyStyle` and `resolveStyle` remain inside the package for tools and tests. They exercise the
  write maps, and `applyItems` with all eight items is tested against `applyStyle`.
- `applyStyle` writes the same record as `applyItems` (`doc.design`, the design items of the style).
- `ArtboardDocument.style` and `DocStyle` are gone. `.glad` load still turns an older file's `style`
  into `design`.

#### 5.8.13 Start blank in a style

Owner decision, 2026-11-02 (editors/design-styles.md, Start blank in a style): a new blank document from the
style site starts in a whole style, texture and ornaments included. Whole styles stay retired
for documents being edited (5.8.11); this is their one use.

- **Static data.** `build-static.ts` also writes `<hash>/style/<NN>.json`, 64 buckets
  (`fnv1a(id) % 64`) of `{ [styleId]: { [item]: optionId } }`: each style's own
  option of all eleven items (`defaults.json`'s first), no values. `stylePath(id)` names a
  style's bucket. Every option a bucket names has its `option/` file.
- **`styleBlank(doc, id, items, values)`** (`src/engine/blank.ts`, its own entry `@gladoffice/stylepick/engine/blank` with `stylePath`,
  outside the engine entry's 42 KB: the app loads it on the first Start blank): each page gets
  empty ornament boxes (`ornamentSlots`) under its other elements for the first kind the style's
  ornaments have, in this order: four corners (16 % of the shorter side, inset 4 %), a frame
  inset 4 %, an edge band at the top and the bottom, or a divider under the title (at two thirds
  of the page without one); stickers are never placed. Then `applyStyle` with a `ResolvedStyle`
  of those items and values writes the whole style (5.8), the record's version from
  `version.json`.

#### 5.8.12 Determinism and the round trip

- Same input → byte-identical `JSON.stringify`: fixed traversal and write order, data in file order,
  seeds from ids; `refit`, `reicon` in paint order.
- §9's "ten style changes and back equal a direct application" holds as deep equality (key order
  ignored: a key one style deletes and another re-adds moves to the end). Every written value is a
  function of the new style, the page's set and inputs the engine never changes (type, role, deco,
  ornamentKind, geometry, paint order, custom, presence of run overrides and point colours). Traps
  and their fixes: absent values mean deleted (5.8.2); hidden ornaments become the canonical blank
  and boxes never change (5.8.6); texture has a fixed id and index (5.8.7); light/dark rule 1
  (5.8.3); runs rewritten by presence, never compared with the base or dropped; body, label and
  button weights never written; icon names through canonical pairs; a button's or badge's plate
  remembers the template's corners on its first write (`plateCorners`, never overwritten) and
  takes them back under a style without its own (5.8.5).
- Recorded exception (2026-12-02): a picture border's colour written without a known colour
  (5.9: the colours there are are kept, a new border takes the page ink) does not round-trip
  when the style in between has no border: the template's border colour is gone, so the border
  comes back in the page ink. With a recorded colour option it round-trips.
- Not covered: photoColour switched between applications; data of another hash. The guarantee holds
  for one data hash: when the previous colour option cannot be fetched (removed in newer data, an
  offline miss) the caller passes none, rule 1 is skipped and rule 2 decides.
- Integration (editor): refit works from nominal sizes. It clears `fontScale` and `lnSpcReduction`
  first, and never changes width, `autofit` or `autoHeight`. The `pages` option keeps the old
  `doc.design` and theme, and Reset design relies on stable element and ornament ids. See
  `docs/spec/editors.md`, "Applying a style".

#### 5.8.13 Tests (`packages/stylepick/tests/engine-*.test.ts`)

roles (table = `ELEMENT_ROLES`, placeholder and footer fallbacks, deco, nulls) · resolve (defaults,
overrides, three errors, all of `defaults.json`) · text (slot, weight, colour per role; zh, ja, ko,
Arabic, Latin pairs; runs by presence; `'runs'`, `'color'` skipped; picture and accent backdrops;
`refit`) · scheme (light, dark, a dark `from-style` light set stable on restyle, theme majority) ·
deco (ground with gradient and scrim alpha, accent, card radius/adj/shadow/outline, line and bar
dividers, border, ornament-line, connector, decoration groups) · frames (mask classes, imageBorder,
photo fields only with photoColour, duotone order) · ornaments (shape and SVG pieces, box kept, edge
tiling, corner flips, blank and reappearing, custom; every piece ≤ 32 KB after encoding, enforced
in `tools/lib/item-checks.ts`) · texture (above ground, replaces, `none`, fixed id, custom; two pages
from a duplicated page share no element id after restyle) · motion (parts, order, stagger, emphasis, `none`, custom kept and ranked,
transition mark) · icons and charts (library, weight, canonical and unmatched names, `reicon`;
series and pie colours, `gridColor`) · apply (input unchanged, byte-identical twice, `doc.design`,
deck theme slots and fonts, `pages`, ten seeded styles then B deep-equals B directly on
`utils/fixtures` documents, `propagateMasters`' fixtures and five templates per document kind).
Tests outside stylepick, on this branch (tests only): PPTX export of an image whose `src` is an SVG
data URL (a PNG drawn by the host rasteriser, the generated-icon path, with the SVG itself beside it
as `asvg:svgBlip`; pptx-mapping.md, Export), and edge `<pattern>` tiling handed to the canvas, the SVG export and the
rasteriser as the same picture (a pixel comparison follows in a Chromium E2E, editor side).

#### 5.8.14 Settled calls (2026-10-20)

- Light/dark by rule 1 of 5.8.3 (the previous colour option), not one luminance threshold.
- Masters and layouts are styled like slides (else `propagateMasters` restores old master graphics),
  without texture.
- `reicon` = every icon whose `generated` changed (its `src` embeds the colour).
- Icon names always go through the canonical Lucide ↔ Phosphor pair, even when that renames a Lucide
  icon under a Lucide style (the round trip needs it).
- Han text is `zh-Hans` until documents carry a language; tables keep a coloured built-in
  `look.style`; connectors take `muted` when the lines role is `line`; eyebrow uses the body font in
  primary; price is a label.
- Artboard side (agreed, no new fields): `LOOK_KEYS` gains `generated`, `chart`, `rows`, `adjust`;
  page `custom` may record `background`; `DecoKind` gains `drawing` (5.8.5). A hand edit of an icon
  (colour, weight) marks `generated` as custom, so later styles leave that icon alone entirely.
- Stylepick side: the ornament validator (`tools/lib/item-checks.ts`) and review sheet check that
  corners face top-left before step 4 (the centre of the outlines lies up and left of the viewBox
  centre, 5 % slack; `tools/lib/svg-extent.ts`).

### 5.9 Items one at a time (Tom, 2026-10-20)

Whole-style restyle is gone from the editor: the user changes one item at a time, with no style.
The items are colour, fonts, lines, shapes, icons, charts, photos and motion (`DESIGN_ITEMS`);
texture and ornaments are dropped, and layout is the editor's own "Change layout".

```ts
applyItems(doc, choice: { [item]: { id, values } }, options?: {
  pages?, previousColour?, current?: { [item]: values }, photoColour? })
  → { doc, refit, reicon }
doc.design = { items: { [item]: id }, version, photoColour? }   // no style id
page.decor = { texture?, ornaments? }   // what the last whole style wrote on the page
designOf(doc)   // the record (an older file's style becomes design at .glad load)
```

`page.decor` holds the texture and ornaments options a whole style wrote on that page
(`applyStyle`, Start blank; only the pages it styled, never a master; no `texture` when the user
set the page's own, which the style leaves). `applyItems` writes neither and keeps it, so
`design_check`'s style check finds, page by page, a texture or ornament set kept from an earlier
style (owner decision, 2026-12-04; agent-editors.md, Design critic).

- **Ownership.** Every property the 5.8 write maps touch has one owner item (`ownerOf` in
  `src/engine/items.ts`):
  - fonts: text and table families and weights, run fonts, a chart's font;
  - colour: text, bullet and table colours, run colours, table cells, page backgrounds and the
    fills of grounds, accents and cards;
  - lines: the strokes of dividers, borders, ornament lines and connectors, and divider and
    connector fills;
  - shapes: a card's corner, shadow, glow and outline, a button's or badge's plate corners
    (and, with motion, `design.states`), and a picture's mask, radius, border,
    shadow and glow;
  - photos: filters and recolour (with `photoColour`);
  - icons: a generated icon;
  - charts: a chart's style fields and series;
  - motion: animations and the page transition.
    `applyItems` runs the 5.8 writes without texture and ornaments, then keeps from them only
    the properties of the chosen items. Everything else stays as it was.
- **Colours inside other items.** A colour change also repaints the colours inside every other
  item's properties: outlines, shadows, icon tints, chart series and duotones. The roles come
  from those items' current values (`current`), or from neutral stand-ins when an item is
  neither chosen nor recorded; the stand-in geometry is never written.
- **Without a known colour** (no colour chosen, no `previousColour`), a chosen item keeps every
  colour the document already had. Colours it adds (a new outline, a new icon accent) take the
  page's ink, its most used text colour, whatever role the option names. Otherwise the round trip
  would break: B over A keeps the colour A added, while B alone would pick its own role.
- **Deck theme:** its colours follow colour and its fonts follow fonts.
- **`refit`** is reported only for fonts. **`reicon`** is reported for icons and colour.
- **Round trip, per item:** A, then B, then A equals A directly, and B over A equals B over the
  template (content equality; key order may differ). This is tested on a sample in
  `tests/engine-items.test.ts`; the 2026-10-20 check on every 5th template (1,151 × 8 items) is
  in the commit message.
- With every item chosen, `applyItems` writes exactly what `applyStyle` writes outside texture,
  ornaments and the record (tested), so the ownership table misses nothing.

### 5.10 Light and dark schemes (owner decision, 2026-10-28)

Exported websites and apps carry both colour sets (editors/design-styles.md, Light and dark colours). The
engine gives a document its scheme, `{ light, dark, shown }` with the eight roles of 4.2:

```ts
schemeOf(doc, colour?: ColourValues) → { light, dark, shown }   // src/engine/dark.ts
rolesOfDocument(doc) → { set: 'light' | 'dark', roles }          // the shown set, by role
otherSet(roles, to: 'light' | 'dark') → roles                   // the derived set
schemeContrast(doc, scheme) → failures                          // body text below AA
```

- **With a colour option** (recorded, or `colour` passed) the scheme is the option's two sets;
  `shown` is the set most pages use by 5.8.3 (ties: light). `applyItems` and `applyStyle`
  with a colour write it into `doc.colorScheme`.
- **Without one**, `rolesOfDocument` reads the roles from the document's own colours, each
  weighted by how much of the document uses it (text by its characters, fills by their area):
  `ground` the most used page ground (5.8.3), and its brightness picks the shown set (dark
  below relative luminance 0.179); `surface` the cards' and panels' fills of that set; `text`
  the most used colour of texts whose role writes `text` (5.8.1), else of any text, on the
  ground or a panel of the same set; `muted` that of `muted` texts, else the second most used
  ink; `primary` the most used chromatic colour (OKLCH chroma ≥ 0.04) of `primary` texts and
  accent fills; `accent` and `accent2` the next ones; `line` the dividers'. A role the
  document does not use is made from the others (`surface` the ground 6 % towards the text,
  `muted` 45 %, `line` 18 %, `accent` the primary, `accent2` the accent).
- **The other set** keeps each role's hue. Dark from light: the ground a deep tone (OKLCH L
  0.2) of the ground's hue, or of the primary's when the ground is grey (chroma ≤ 0.03), the
  surface 0.06 lighter; text a pale ink of the text's hue, muted, primary, accent and accent2
  moved in lightness until they read at 4.5:1 on the surface and the ground (accents are inks
  too: eyebrows, links, prices); line 18 % from the ground to the text. Light from dark
  mirrors it (ground L 0.985).
- **The contrast check** looks at every text that does not lie on a picture, in both schemes
  (the other one by editors.md's swap, so what keeps its colours is checked as it stays): its
  colour and its run colours against its backdrop (the backdrop of editors/design-styles.md, Light and dark
  colours, else the page background). Below 4.5:1 is a failure, 3:1 for large text (24 px, or
  18.66 px from weight 700, the size as WCAG reads it on a laptop screen: a deck's slide shown
  1280 px wide, a design or video at its design scale, a website or app as it is; `wcagScale`
  in `packages/artboard/src/utils/pages.ts`, as the design critic reads it, 2026-11-15). A text or backdrop with alpha below 1 is blended over what lies
  under it; a translucent backdrop over a picture skips the text.
  A texture is part of its backdrop (owner decision, 2026-10-28): the page's or the shape's
  texture tile counts as its mean colour (`tileColour`, the PNG's pixels averaged; a tile is
  read only as a generator tile of at most 4,096 px a side, its pixel data inflated into
  that size and never past it, since a .glad file can carry any PNG: security review
  2026-11-13, acceptance `a tile whose picture data inflates far past its size is read
only up to its size`) laid over
  the colour under it at its opacity; a picture fill without a texture at least half opaque
  is a picture, and the text on it is skipped.
- **The batch check** (`bun tools/engine/scheme-check.ts`): every website and mobile-app
  template, its derived scheme and the check in both schemes; it writes
  `packages/stylepick/tools/engine/color-scheme-check.json` (per template: the scheme and the
  failures, light and dark) and prints the counts. It changes no template.
- **Acceptance** (`packages/stylepick/tests/engine-dark.test.ts`): `a document's roles come
from its own colours by role`, `a dark document's shown set is dark and its light set is
derived`, `the derived dark set reads at AA`, `a colour option is the document's scheme`,
  `applying a colour option records both sets`, `the contrast check lists text below AA in
either scheme and skips text on pictures`, `the contrast check reads a texture as part of
its backdrop in both schemes`.

## 6. Image library

No new pictures are produced for the library (Tom, 2026-10-20), apart from the person
pictures below, decided earlier for the style cards (byeskills B43). It is built from the
pictures that exist: a chosen style uses its matching pictures where they exist; the
better a picture matches, the earlier it is used; when the matching ones run out, others
follow.

- **Sources**: every template picture, current and future: all `asset:` pictures in
  `packages/templates/assets` (currently about 11,500) and every picture that arrives with
  a Dot delivery or any new template; plus the 2,549 style pictures (a still life and a
  landscape for every style, a person for 379), imported into `packages/templates/assets/img/`
  with 600×400 thumbnails in `img/thumb/` and records in `assets/manifest.json` (IMAGES.md ›
  Style pictures). The thirteen styles of 2026-12-02 added 30 (Dot's STYLES14-P on `img2`: 13
  still, 13 scene, 4 person) and the eight styles of 2026-12-30 added 19 (Dot's STYLES8P on
  `img2`: 8 still, 8 scene, 3 person); the stimuli manifest holds 2,659 rows.
- **Person pictures** (byeskills B43, Tom 2026-10-19; restored 2026-10-21): a third
  stimulus picture for the 379 styles that draw people (the former families photography,
  painting, drawing, printmaking, art movements, animation and comics, genre, and the East
  Asian painting and print styles; not folk crafts, professions, literature, design or
  architecture). One fixed scene, only the rendering changes: an adult reading a book in a
  chair by a window. Made by Dot and reviewed one by one, like the stimuli (380 planned; the
  storyboard-sketch picture was rejected).
  They show on the style cards (section 7) and join the library with the subject "person".
- **Subjects**: `data/subjects.json`, 14 groups and 62 subjects (`<group>/<subject>` ids,
  names in 20 languages, English keywords). `data/picture-subjects.json` gives every picture in
  `packages/templates/assets/manifest.json` its subject: style pictures by theme (still →
  home/still-life, scene → nature/countryside, person → people/portrait), template pictures
  labelled by Codex (gpt-6-astra, xhigh) in parallel shards from their "Subject" sentence, prompt or
  description, merged and checked by script (`tools/subjects/label-shards.ts`,
  `build-picture-subjects.ts`; rerun them for new pictures). Dot deliveries should name a subject id
  from the list. The picker entry exports `subjectOf(text, data)` (a keyword fallback: about a third
  agree with the labels) and `similarSubjects(id, data)` (the other subjects of its group, for the
  ranking's "similar subject" tier).
- **A picture record** holds subject, style, main colours, aspect, where text can sit,
  licence (CC0-1.0), generator and prompt. Subjects come from the generation prompts in
  `packages/templates/assets/manifest.json` (5,195 of 7,832 prompts already contain a
  "Subject:" sentence, and new prompts must, AUTHORING.md › Restylable templates), from the
  "picture subjects" lists Dot delivers for pictures without one, and from model labelling
  for the rest, checked by script; styles from the template's `styles` and the stimuli
  plan; colours, aspect and text side are measured from the pictures. A record may also
  have a **medium** (2026-12-01; IMAGES.md §12): a style sample's comes from its style's
  `category` or id where they name one plainly; the library browser and `picture_search`
  filter by the Type it gives with the picture's kind.
- **Growing with the templates**: records are built incrementally by a script that runs as
  part of importing templates and assets, and again in the template build, so the validator
  reports any picture without a record. A record comes from the prompt's "Subject:"
  sentence, the template's `styles` and the measured colours, aspect and text side; model
  labelling is used only for pictures that still lack a subject. Dot delivers new
  templates daily (possibly about 1,000 a day), and their pictures join the library with
  no extra work.
- **Not in the library**: pictures with the role `logo`, `icon` or `qr`, empty photo frames,
  and pictures listed in step 4 as having decoration or texture baked in.
- **Template slots**: each picture slot of a template gets a subject, from its picture's
  record and the element role.
- **Filling at creation**, for each slot, candidates are ranked: same subject and style;
  same subject, similar style (by `similar`); similar subject, same style; same style, any
  subject; anything. Aspect and text side lower the rank when they do not fit; no picture
  is used twice in a document; when the matching pictures run out, the others follow in
  rank order.
- A picture flagged `crop-square-tight` is skipped for a slot whose aspect (width / height) is
  below 1.3 (`pictureFitsSlot`, `packages/templates/scripts/picture-library.mjs`).
- **After creation** (Tom, 2026-10-20) pictures that came from a template (`asset:` sources) follow
  the style: a change of style replaces them with ranked pictures for the new style, in the same
  undo step (on gallery cards, at creation and mid-edit; "Also change pictures", on by default).
  The user's own pictures never change. "Replace image" lists
  candidates ranked for the current style and the slot's subject; with an image-capable AI
  configured by the user it also offers "Generate in this style", an extra, not the main
  path.
- **Hosting**: the existing asset packs, on the template and picture hosting already
  planned (TODO.md, the template and picture site split); the library adds records, not
  pictures. The style pictures live with the template pictures and are served from img0 like
  them; at the asset-pack cutover they leave git with the other template pictures.

## 7. Picker and restyling

**In the template gallery** the picker is a filter (owner decision, 2026-10-20): it lists
the styles the templates in scope have, with their counts, and "Any style" (the default)
clears it; the templates stay as designed. A style card shows the style's still life,
landscape and, where it exists, its person picture. In the editors a document changes
one design item at a time (editors/design-styles.md, Design panel).

**While editing** (Tom, 2026-10-20; supersedes the Style panel). A Design panel lists the
eight design items, each with options previewed on the current page; choosing one changes only
that item, in one undo step (`applyItems`, 5.9). "Back to the template's design" re-applies the
source template. "Change layout" opens the editor's template library. There is no style choice in the
editors.

**The picker** (shared by both): 12–24 recommendations from document kind, use and the
current style's temperament; search over names and keywords in the user's language; "More
like this" on every card; browsing by the category tree with facet filters (era, region,
use, complexity, temperament sliders); "Not sure?" — a few rounds of choosing between
pictures, built from the byeskills session engine; favourites (a favourite may carry tuned
items) and recently used.

**Speed.** Only visible cards render, styled in a worker and drawn small; large documents
preview the current page only. Stylepick data and the picker load on demand: they never
enter the initial bundle or the template catalogue index and shelf (their size budgets
stay as they are); restyling gallery cards adds nothing to the index.

### 7.1 Picker data (`@gladoffice/stylepick/picker`)

A separate entry from the engine, code only (≤ 20 KB gzip, checked), pure. Its data are static files
written with the engine's (5.8.11), one pair per interface language (zh-TW generated from zh):

- `browsePath(lang)` → `<hash>/picker/browse-<lang>.json` (≤ 80 KB gzip, checked for every language):
  styles with names, categories, facets and pictures; the category tree; the facet definitions;
  each item's options with names and suits. Packed without repeated keys; `browse` unpacks it.
  A style's pictures are one digit (still and scene, those and a person picture, none yet) when
  they are the plain `<id>--<theme>` ones on `img0`; a style whose pictures have other names
  (`img2-<id>--still`, architecture.md, Pictures site → `img2`) adds a tenth field listing
  them, comma-separated, so the picker never builds a picture name from a style id.
- `styleNamesPath(lang)` → `<hash>/picker/style-names-<lang>.json` (≤ 32 KB gzip, checked):
  style id → name, the browse file's names alone, for a template preview's Style row
  (shell.md, Preview facts link to the gallery); generated with the rest, never in git.
- `searchPath(lang)` → `<hash>/picker/search-<lang>.json` (≤ 320 KB gzip, checked; fetched on the
  first keystroke): per style its names in the language, all its keywords in their order, the
  words of its tags (`data/keywords/<lang>.json` `tags`) and the names of its family and
  sub-category, then the English name, keywords, tag words and category names and the aliases
  (owner decision, 2026-11-09: nothing cut; the budget was 120 KB while each style kept only its
  first keywords, which left out Chinese keywords meaning "funny"). Sizes on 2026-11-09: 109 KiB
  gzip (English) to 297 KiB (Russian), most languages 220–280 KiB (before: 98–113 KiB). `searchDocs(file)` →
  `{ id, terms }[]`, indexed by the app.

```ts
const p = browse(file)   // one language
p.listStyles(): StyleCard[]   // { id, name, category, facets, pictures }
p.categoryTree(): Category[]
p.facetDefs(): { era, regions, uses: { id, name, codes? }[]; complexity: [1, 5]; axes: { id, name, low, high }[] }
  // regions: UN M49 sub-regions (data/regions.json), named by Intl.DisplayNames, `codes` their countries
p.recommend({ docKind, use?, current?: { id, items? }, n }): string[]   // 12–24
p.similar(id, n): string[]
p.optionsFor(item, current?: { id?, items? }): string[]   // current option, own colour, then by fit (no style: by popularity)
p.optionName(item, id): string                          // English where missing
p.startSession(seed): { round(): { a, b, axis }; choose(side: 'a' | 'b'): void; done(): boolean;
  result(n): string[] }                                  // a, b: `<style>--still` picture names
```

- `recommend` (Tom, 2026-10-20): deck → business, education, technology, nonprofit-public; site →
  business, food-drink, fashion-retail, travel-outdoors, real-estate-architecture, culture-arts;
  app → technology, wellness-beauty, personal; design → any use (`use` replaces the kind's list).
  Ranked by temperament distance to `current`, else to the pool's centre; ties by id (code-point
  order everywhere, never the host locale).
- `similar`: same level-2 category first, then level-1, then the rest, each by temperament distance.
- `optionsFor`: the current option, for colour the style's own `from-style:<id>`, then the item's
  options by `scoreOption` against the style. Without a style (the item panels of 5.9), it ranks
  options by popularity instead: the browse file lists each item's options by how often styles
  choose them in `data/defaults.json` (4 points as the default, then 3, 2 and 1 for the three
  alternatives), ties by id.
- "Not sure?" (Tom, 2026-10-20): a light picture duel, not the byeskills quiz engine (that needs the
  whole catalogue data). Six rounds; each shows the still pictures of two styles far apart on the
  least-asked temperament axis on which the 200 styles nearest the estimate differ most (ties in a
  seeded order) and near the estimate on the others; a choice pulls the estimate
  toward the chosen style (0.6 on that axis, 0.2 on the rest); `result` ranks styles by distance to
  the estimate. Seeded: the same choices give the same rounds.
- Picture names resolve through `pictureUrl(`${name}.webp`)`; cards use the thumbnail
  (`{ thumb: true }`), and the duel shows each style's own still picture from its card. The map
  is `stimuli/manifest.json`. It holds `still` and `scene` for
  every style and `person` for 379 styles; a row's `site` (N ≥ 1) puts its picture on picture
  site N as `img<N>-<id>.webp` (`stylePictureFile`, `@gladoffice/stylepick/picker/pictures`;
  architecture.md, Pictures site → `img2`). `flags: ['crop-square-tight']`
  marks a person picture that is fine at 3:2 but not in a square or portrait slot. Style colours
  come from the still and scene pictures only.
- Search indexing, favourites (tuned ones included) and recent belong to the app. A tuned
  favourite is `{ id, items }`, and `resolveStyle(id, items)` accepts any items.

### 7.2 Style descriptions (owner decision, 2026-10-28)

Every style of the catalogue has a short description: two or three plain sentences on what it
looks like (forms, colours, materials, typical marks), where and when it comes from when it is a
movement, tradition or craft (the region and the craft named correctly), and what it suits.
Accurate and neutral: no marketing, no second person, no brand, product or living artist names,
no invented facts. The style site shows it on each style's page (styles-site.md); the app's
style picker no longer shows it (owner decision, 2026-11-03: simpler style cards; editors.md,
Style card).

- **Languages.** Written in English (the source), French, Simplified Chinese, German, Spanish,
  Japanese, Korean, Portuguese (Brazilian, the `pt` interface language), Italian, Russian,
  Arabic, Hindi, Indonesian, Vietnamese, Thai, Dutch, Polish, Czech, Malay and Hebrew
  (`DESCRIPTION_LANGS`, the twenty written interface languages; the last eleven translated by
  Dot, 2026-11-01); Traditional Chinese is generated from Simplified at build time with
  `tools/zh-tw.mjs` (`toTraditional`), never translated. A language without descriptions
  shows none: never English text in another language's interface (i18n.md, Runtime).
- **Data.** `data/descriptions/<lang>.json`, `{ "<style id>": "text" }`, one style per line in
  id order (about 0.4 MB for English, about 9.9 MB for all twenty). `data/descriptions/check-report.json`
  keeps what the fact check changed or flagged.
- **Static files** (written with the others, 5.8.11): `<hash>/describe/<lang>/<NN>.json`,
  `{ [styleId]: text }` in the briefs' 32 buckets (FNV-1a of the id, 8), for the twenty languages
  and zh-TW. `descriptionPath(id, lang)` from the picker entry gives a style's bucket, or
  `undefined` in a language without descriptions. One bucket is about 4 KB gzip; nothing of it is in the initial
  bundle, the browse or the search files (the app no longer reads them, 2026-11-03). A static style site reads the same buckets (or the data files).
- **Production** (`tools/descriptions/jobs.ts`, `run.sh`; the script never writes a description):
  1. `prepare write`: shards of 40 styles without English text, each with the style's id,
     names, family, category, era, regions, uses, tags, summary, how it works, avoid list,
     keywords, prompt and showcase-picture prompt and the rules; Codex `gpt-6.1-sol` at xhigh
     writes them; `merge write` keeps those that pass the checks below.
  2. `prepare check`: a second Codex `gpt-6.1-sol` xhigh pass checks every English text against
     the same data and the rules; `merge check` applies its corrections (checked again) and
     records each issue and remaining doubt in `check-report.json`.
  3. `prepare translate --lang <l>`: shards of 140 with the English text and the style's name in
     that language (`localName`); Codex `gpt-6.1-sol` xhigh translates (glossary: i18n.md); `merge
translate-<l>`.
     `run.sh` runs at most eight shards at once, each only while 15 GB of memory are available,
     and retries shards without a complete output twice. A new style is filled by the same steps,
     which only take styles without text.
- **Checks** (`tools/descriptions/check.ts`, `jobs.ts check`): every catalogue id has text in all
  twenty languages and no unknown id; English has 2-3 sentences and 140-460 characters, no CJK,
  no exclamation mark, second person or marketing words; translations differ from English and
  keep its length within a band per script; no line breaks, markup or placeholder characters;
  Chinese and Japanese follow i18n.md's CJK typography (`tools/cjk-typography.mjs`, which checks
  the zh and ja files too); French has non-breaking spaces before `: ; ! ?`.
- Tests (`packages/stylepick/tests/descriptions.test.ts`): `every style has a description in the
twenty languages and no unknown id`, `every description passes the mechanical checks`, `the
checks reject wrong sentence counts, lengths, markup and CJK spacing`, `description buckets are
written for the twenty languages and zh-TW, generated from zh`, `a language without descriptions
has no description path`.

## 8. AI

GladOffice calls only the user's own AI.

- Asked for a design in a named style, the AI gets that style's prompt (8.1). The short
  brief, still built for `gladoffice guide style`, comes from the byeskills fragments (six languages; other languages get English with an
  instruction to answer in the user's language): the style in one line, the copy voice of its two
  strongest temperament poles, the composition of the strongest, and what to avoid. Static files
  `<hash>/brief/<lang>/<NN>.json` (`{ [styleId]: text }`, 32 buckets by FNV-1a of the id,
  `BRIEF_BUCKETS`, which the descriptions and the prompt data share; 64 until 2026-11-08, halved
  when every site language gained prompt data, Style data translations below);
  `briefPath(id, lang)` and `styleBrief(file, id, lang)` from the picker entry.
- The AI writes content by role (`write_content`); styling is the engine's job.
- The system prompt carries no style brief (2026-10-20). `restyle_design {items?, palette?,
mode?, font?}` changes design items. `gladoffice guide style <style-id>` prints a style's
  brief.

### 8.1 Style prompts (Tom, 2026-10-20)

The style data lives on to feed prompts: a reference for an AI that makes something in a
style, never a rigid spec. Wording (owner decision, 2026-11-13): the prompts call the deck
kind a "presentation", never a "slide deck", and say "image" where they addressed the reader
with "picture" ("Images", "Shapes and image frames", "each image prompt"); code identifiers,
keys and ids keep `picture`. It has three audiences, and each prompt is worded for one of them:

- **`template`**: maintainers and Dot, making at least one template per style. It is the
  fullest version, with a plan per document kind and the picture-prompt pattern.
  Coverage (owner, 2026-11-12): each picker style should have at least one website template
  and one presentation template, and a layout look such as Masonry (`masonry-layout`) at least
  one website template. `tools/style-coverage.mjs` still counts templates per style and
  category only and does not check this. For the five styles of 3 (Five more styles) and
  Masonry, the templates this rule still requires (a website and a presentation for each style
  as far as missing, a website for Masonry: nine) are made in the Beta samples job. For the
  thirteen styles of 3 (Thirteen more styles) Dot makes a website and a presentation each, and a
  website built on the Honeycomb layout (a hive section; owner, 2026-12-02); in the motion-led styles
  (`kinetic-type`, `vhs`, `terminal-session`, `tokyo-night-street`) both templates move.
- **`user`**: someone who copies the prompt into their own AI. It has no internal plans or CJK
  notes, and ends with the style's "as a light touch". With `plan: true` and a `kind` (the
  style site's Made for choice, styles-site.md, Prompt; owner decision 2026-10-31) it opens
  with that kind's line ("Design a website in the … style.") and gains the kind's page
  plan under Composition; without `plan` the kind changes nothing, as the app's picker
  copies it.
  It ends with a **design guide** when the caller passes one (`guide: { title, text }`, the
  caller's copy of `DESIGN_GUIDE` or `DESIGN_RULES`, ai.md, Design rules, so the stylepick
  bundles never carry it): after everything else, the example links included, under the
  caller's heading. The styles site passes the prompt language's translation where there is
  one, else the English text under its English heading (styles-site.md, Prompt, Design
  guide); the in-app agent, the CLI and the MCP server keep the English guide and rules. Template, AI, short and picture prompts never carry one. `withGuide` adds
  it to a prompt made without it, exactly as `stylePrompt` with `guide` would end it. The
  styles site passes the full guide by default and the short rules on request (styles-site.md,
  Prompt; owner decision, 2026-11-08, after a blind test where the full guide by default
  scored best). The translated guide the prompts carried from 2026-11-02 ("How to work",
  "Craft" and a block per kind) is gone: `DESIGN_GUIDE` supersedes it. An **AI prompt**
  (`purpose: 'ai'`, the editors' `style_prompt` and the CLI's `guide style --prompt`) carries
  the style only (owner decision, 2026-11-08): the in-app agent has the full guide in its
  system prompt, and the MCP instructions tell outside agents to read `guide("design",
"design")` before a new design. Acceptance (`packages/stylepick/tests/prompt.test.ts`): `end
a full user prompt with the given design guide, in English, after everything else`, `carry no
design guide without one: user, template and AI prompts alike`.
  With `examples`
  (absolute addresses: a live web page, style pictures, template previews; the style site's
  choice, styles-site.md, Prompt) a user prompt ends with "Examples to study", before any design guide; a language
  without its own `examples` strings uses the English ones, with an English colon
  (`withExamples` adds the section to a prompt made without it). Short prompts
  (`length: 'short'`) leave it out. A user prompt for a kind opens with `forUserKind`, not the
  template maker's `forKind`.
  Acceptance (`packages/stylepick/tests/prompt.test.ts`): `end a user prompt with example links
when given, in English where a language has no labels`.
  **Fonts** (owner decision, 2026-11-02). With `fonts: { source, base? }` a prompt gains a
  "Fonts" section after Type that tells the AI how to load each family it names (the style
  site's Fonts choice, styles-site.md, Prompt; the app's picker passes none). The data
  (`fonts.faces`, `PromptFont`) holds one entry per family with every role it plays
  (headings, body text, quotes, and the zh, ja and ko headings and body text), the weights
  those roles use (body text adds 700 for emphasis where the family has it), its folder on
  the font site, its generic family (serif, sans-serif for sans and display faces,
  monospace, cursive for handwriting) and the weights Google Fonts serves for it. A user
  prompt names the CJK faces of its own language only (none in English, French and
  Spanish); template and AI prompts name all three. The sources:
  - `gladoffice` (the default choice): per family its roles, one
    `<link rel="stylesheet" href="https://font0.gladoffice.com/<slug>/font.css">` line and its
    `font-family` with the generic fallback.
  - `google`: one `https://fonts.googleapis.com/css2?family=…&display=swap` link for every
    family Google Fonts has (the exact family name; `:wght@…` with the weights used, each
    one Google lacks replaced by its nearest; none for 400 alone), then each role's
    `font-family`; a family Google Fonts lacks gets the GladOffice line, after a sentence
    saying so.
  - `download`: three steps (download each of the family's zips and unzip them all into
    its folder next to the page, keeping the licence; link its stylesheets; set its
    `font-family`), then per family the zip of each face its weights use
    (`<base><slug>/<slug>-<face>.zip`, one per face since 2026-11-03, architecture.md, Fonts
    site; `PromptFont.downloads`: per weight the upright face that covers it, else the
    nearest upright face, italics only for a family without upright ones, so body 400
    with 700 for emphasis is `-400` and `-700`, or the one `-100-900` of a variable
    family), its folder `fonts/<slug>/`, a relative link line per face
    (`fonts/<slug>/font-<face>.css`) and its `font-family`.
    Every source ends with: if a font fails to load, fall back to the nearest generic family,
    never another named font. The Google names come from `data/google-fonts.json` (family →
    Google's weights, or null), written by `bun tools/prompts/google-fonts.ts` from Google's
    catalogue kept in the repo (`packages/templates/tools/fonts/catalog.json`); `--live`
    checks the names against fonts.google.com once (2026-11-02: every one matched; only
    Xiaolai SC of the prompt families is not on Google Fonts). Nothing reads Google at
    runtime. `PromptStrings.fonts` is optional; a language without it uses the English lines
    with an English colon. Acceptance (`packages/stylepick/tests/prompt.test.ts`): `give a
Fonts section that links the GladOffice fonts, one line per family`, `give one Google Fonts
link with the weights used, and the GladOffice link for the rest`, `give each font the zips
of the faces it uses, its folder and their relative links`, `pick the faces a font's weights
need, upright, else the nearest`, `name the CJK faces of a user prompt's own language,
and all three elsewhere`, `know every prompt font on Google Fonts by its exact name, from
the catalogue in the repo`.
- **`ai`**: the in-app AI. It has no picture prompts.

**Picture purpose** (owner decision, 2026-11-04). `kind: 'picture'` makes one short,
plain-text paragraph for an image-generation model. It starts with the existing
`StylePromptData.image` pattern, used once, with its `{subject}` replaced by the literal
`[subject]` for the reader to replace (a pattern without `{subject}` gets a leading
`[subject]`), so `[subject]` appears exactly once. It then adds only what the pattern lacks:
the style name and summary, image-relevant parts of `look`, `photos` and `shapes` (medium,
texture, stroke, material and appearance), the leading palette's existing hex values
(`ground`, `text` as foreground marks, `primary`, `accent`, `accent2`, without page or
control roles). Composition and lighting come
only from that data; no page layouts or invented image directions. Sentences already in
the pattern are not repeated. The pattern is the data language's own (owner decision,
2026-11-08, reversing the English-only pattern of 2026-11-04): `tools/prompts/data.ts` reads
the style definition's `prompt` section in that language, English until it is translated
(Style data translations, below); the English section is the source used for the Dot
showcase prompts recorded in `stimuli/plan.json` and `stimuli/manifest.json`. Do not
introduce another image-pattern catalogue. A prompt whose pattern is translated opens with
it, `[subject]` once, and repeats no English: its data carries `imageRules`, the default
avoid items the English pattern already rules out (`no text`, `no logos`…), which a
translated pattern cannot be read for.

The paragraph ends with a changeable default aspect ratio of `3:2` and an avoid list:
text or lettering, logos, watermarks, real brands and real people, each left out when the
English pattern (`imageRules` for a translated one) already rules it out (`no text`, `no logos`, `no people`…; `no readable words` rules out text or lettering too, since such a pattern keeps unreadable letter shapes, as in kinetic typography), plus
image-relevant parts of the style's own `avoid`. For the four regression styles: Memphis keeps gradients,
realism, muted earth tones and subtle minimalism, dropping its busy-page clause (including
the translated equivalent); ink wash keeps its whole list (seals/calligraphy, coloured
fills, perspective realism, false digital ink and uniform density); 8-bit pixel art keeps
its whole list (blur, gradients, excess colours, mixed pixel sizes and high-resolution
detail); record label keeps its whole list (headphones, vinyl, waves, equaliser bars,
microphones and generic neon). Mixed summary/look clauses about typography, navigation,
page layout or the web are omitted. Picture-frame masks and neutral photo treatment add
no image directions; use substantive treatments such as film or risograph only.

`plan`, `length`, `fonts`, `examples` and `purpose` have no effect for `picture`;
`withExamples` leaves the result unchanged. There are no headings, sections, font
instructions, links, page-design directions or reference/rule-book line. Fixed words
live in one `PromptStrings.picture` block; per-kind page plans use
`PageKind = Exclude<PromptKind, 'picture' | 'designmd' | 'video'>`. The app picker, AI surfaces and CLI/MCP
retain only their existing page kinds (the CLI/MCP add `video` and `designmd`). The developer prompt-printing CLI accepts picture.
Acceptance (`tests/prompt-picture.test.ts`): `picture prompts are one paragraph with a
subject, image palette, aspect ratio and avoid list`, `picture prompts ignore page options
and appended examples`, `picture prompts reuse image data without page directions or
duplicate sentences`, `a translated picture pattern opens the prompt once, with no English
repeat`, `picture prompt output stays stable in all six languages` (its snapshot changes when
patterns are merged).

#### Prompt fields and the final check (owner decisions, 2026-12-02)

Borrowed from the style-library studies (ideas only), after a value review that kept only what
clearly improves output: numbers, a check list and two ways of writing `avoid`. No new prose
fields (a north star, loud/calm notes, colour intents, signature pieces, native motion moves,
render pitfalls and sound palettes were dropped in that review).

- **Prompt fields** (`data/prompt-fields.json`, `{ [styleId]: { area?, type? } }`): numbers, the
  same in every language, every field optional. A style without an entry has none and its
  prompts stay as they were. `tools/prompts/data.ts` copies them into `StylePromptData`
  (`area`, `type`). The static data ships them once, not per language: the prompt buckets
  leave them out (an English bucket stays under its 210 KB: 200 KB until the catalogue grew to 1,134 styles) and `<hash>/fields/<NN>.json`
  (`fieldsPath(id)`, `{ [styleId]: { area?, type? } }`, the same 32 buckets) holds them;
  `createPrompts` reads both and merges them, a missing fields file only dropping the numbers.
  The styles site builds its own buckets from `promptData` and so carries them in each. The
  validator (`checkFields`, `bun run validate`) refuses an unknown style,
  role, tier, case or key, a value out of range, and an entry, `area`, `type` or tier that is
  not an object (each style checked on its own, so one bad entry never stops the rest). The bulk is Codex's (Alpha); ten styles are
  seeded by hand (art-deco, bauhaus, crayon-book, glassmorphism, ink-wash, memphis,
  neo-brutalism, pixel-8bit, prof-record-label, swiss).
  - `area`: each palette role's share of a design's area, 0–1, for any of `ground`, `surface`,
    `text`, `muted`, `primary`, `accent`, `accent2`, `line`; the shares sum to at most 1.
  - `type`: `ratio` (the type scale's ratio, 1.05–1.7) and, for any of the tiers `display`,
    `heading`, `label` and `body`, `{ tracking, case, lineHeight }`: letter spacing in em
    (−0.1 to 0.3), one of `upper`, `lower`, `title`, `sentence`, `small-caps`, and a unitless
    line height (0.8–2.2).
- **Where they go.** A share follows its role, "(about 60 %)", in the Palette of page and video
  prompts, the palette of a picture prompt and the colour tokens of a DESIGN.md. The type
  behaviour adds to Type a line for the ratio and one per tier ("Labels: all capitals, letter
  spacing +0.12 em, line height 1.2"); a DESIGN.md adds the tier lines after its line heights,
  and its tokens (`designTokens`: the scale and the heading and body line heights) take the
  style's ratio and line heights over the density's defaults. No field goes into a video
  prompt's Motion or Video sections, so their budget (Video, Length) is unchanged.
- **Strongest moves.** Every user and template prompt (any kind, any length; not AI prompts and
  not a DESIGN.md, and not a picture prompt, which is the same for every purpose) ends The look
  with one generic line, worded for every kind (a page, a deck, a video, a card): "Spend the style's strongest moves on the one thing to see first; running
  text and small details stay plain and readable."
- **Before you finish, check** (B2). A full user or template prompt of any kind but picture,
  and every DESIGN.md, ends the style's own text with this section, before any "answer in"
  line, example links and design guide (which stay after everything else). It is made from the
  data only and names no tool, in this order:
  - the colours of each set the prompt shows (a DESIGN.md names them "Light scheme" and "Dark
    scheme", as its colour tokens do), each with its share where the style has one (one hex in
    two roles, as ink wash's text and main colour, is listed once with the shares added up),
    and the derived label colour on the main colour (`on-primary`) where the palette does not
    hold it;
  - the font families and weights: the Latin roles' and those of the CJK scripts the prompt
    names faces for (a template prompt's CJK line names all three; a user prompt's Fonts
    section its own language's; a DESIGN.md its own language's), so the check never forbids a
    face the prompt asks for;
  - "Body text only in these colour pairs (4.5:1)": the DESIGN.md pairs (one `PAIRS` list) that
    reach 4.5:1, by hex and ratio, de-duplicated;
  - "Text of at least 24 px, or 18.7 px bold, may also use these pairs of at least 3:1
    (smaller headings may not)": the pairs from 3:1 to 4.5:1 (WCAG's large text; a 21 px
    heading is not large). A DESIGN.md's Never section then lists only the pairs below 3:1, so
    it never forbids a pair this line allows;
  - where the label colour on the main colour stays below 4.5:1 (it is already the better of
    white and the dark text), a line naming that best pair and its ratio, to set labels large
    and bold, never silence;
  - the style's `avoid` and, where the data has one, its `never` items (feature-detected: a
    string or a list of strings). The build renders each never list (4.5) into the prompt
    data's `never` in every data language (`tools/prompts/never.ts`): the flags, the hue
    families and the largest corner as sentences from `PromptStrings.never` (a language
    without that block, or with a stale one, uses English), then one sentence per item naming
    its options by their names in that language (English where one is missing; the lines,
    shapes, photos and icons labels are the prompt's own). The static data ships them outside
    the language buckets, in `<hash>/never/<lang>/<bucket>.json` (`neverSentencesPath`), since the
    English buckets have no room for them; `createPrompts` merges that file, and a missing one
    only leaves the check without them (an AI prompt, which has no check, does not read it; a
    fields or never file that is there but is not valid JSON is an error, never a quiet gap). The styles site and the CLI read the same data
    (`promptData`; the CLI bundles `never/en`). Acceptance (`tests/prompt-never.test.ts`):
    `a style's never items are in its final check, by option name, in English and German`,
    `a style without a never list gets no never items`, `the static data ships the never
items outside the language buckets, and the adapter merges them`;
  - "If you can preview or render your result, look at it and fix anything that breaks this
    list." A prompt with a design guide leaves this line out, since the guide ends with its own
    render-and-review request (`REVIEW_REQUEST`, styles-site.md, Prompt); `withGuide` drops it
    the same way, so its result equals `stylePrompt` with the guide.

  Short and AI prompts do not carry it.

- **Strings.** One optional `PromptStrings.check` block (the strongest-moves line, the share,
  ratio, tier and case words, and the check list's words). A language without it, or with a
  stale one (a key missing at any depth, `complete`), uses the English block, as `video`; the
  parity test checks it where present. One optional `PromptStrings.never` block (the item
  labels the prompt has no other word for, the hue names, the flags and the corner sentences)
  works the same way, separately, so a check translation never goes stale for it. Translation: Dot.
- **CLI.** The bundled CLI carries `<hash>/fields/` beside the English prompt and brief buckets
  (`packages/cli/build.mjs`), so an installed CLI or MCP server prints the numbers.
- **Avoid, written to stop confusion and drift** (for Codex's bulk; no new field or section, so
  the translations reuse the avoid pipeline and the picture prompt's avoid list keeps working).
  Each clause of `avoid` stays one noun phrase without commas.
  - The confusable neighbour: one clause naming the nearest style the result is mistaken for
    and the trait that would make it that style, e.g. for Memphis "the sober primary-colour
    order of Bauhaus".
  - Hand-drawn styles (drawing, painting, craft and the hand-made print styles): one or two
    clauses naming the look an image model falls back to, e.g. "vector-clean outlines",
    "uniform digital line weight", "glossy 3D mascot rendering".

Acceptance (`packages/stylepick/tests/prompt-fields.test.ts`): `the prompt fields file is valid
and seeds ten styles`, `the validator refuses unknown styles, roles, tiers and values out of
range`, `shares and type tiers reach page, picture and DESIGN.md prompts`, `full user, template
and DESIGN.md prompts end the style's text with the final check, made from data`, `the final
check reads never items when the data has them`, `the strongest-moves line is in user and
template prompts only`, `the static data ships the fields once, outside the language buckets,
and the adapter merges them`, `the final check lists body-text pairs at 4.5:1, large-text pairs at
3:1 and the best button label`, `a design guide drops the check list's look-and-fix line, and
withGuide does the same`, `a stale translation of the check words falls back to English, nested
keys included`, `a language without the check words uses English`, `the final check names one
colour once, lists the CJK faces the prompt names, and the template tool falls back to English
words` (the template-authoring tool, `tools/prompts/style-prompt.ts`, composes through
`stylePrompt` as the app does), `a DESIGN.md never forbids a pair its final check allows for
large text`; CLI
(`packages/cli/tests/dist.test.ts`): `the bundle carries the English style data: style_prompt
works without a checkout` (with the fields folder).

#### Video (owner decision, 2026-11-13)

`kind: 'video'` is a prompt for making a video in the style: in Remotion, in HyperFrames or
in GladOffice's Video editor. The same words serve all three: durations in ms with frames at
30 fps, named easings, no library calls or API names.

- **Sections.** It is the page prompt (any purpose and length) with two sections added after
  Composition: **Motion** (varies by style) and **Video** (fixed rules, one value by style). It
  opens with its own line ("Make a video in the … style.", `video.intro`) for every purpose,
  in place of `forKind`, `forUserKind`, `forUser` and `forAi`. It keeps the look, palette,
  type, Fonts, lines and shapes, Composition's density and layouts to vary between (from shot
  to shot), pictures, avoid, the light touch, examples and the design guide, as the
  purpose and options give them. It drops the page plan (`plan` changes nothing): the Video
  section's shot line takes its place. `length: 'short'` keeps both sections.
- **Film, not slideshow** (motion craft round, 2026-11-15; the study's 7.1). The first version
  was a slideshow recipe ("fade in, 500 ms" for every part, "Between scenes: cross-fade",
  "One idea per scene, 4–6 s each"), and that is what a user's AI made from it. The prompt now
  gives film rules, still driven by the style's motion: arrivals by role, exits 40–50 %
  shorter, a signature transition from the style's own medium, no cross-fade, shots of
  1.5–4 s around one carrier object with caused cuts and 3–5 kinds of transition, the reading
  formula, the photo rules and the realism rules (since 2026-11-18 in the motion guide the
  prompt ends with, below). It names nothing the engine cannot do today.
  The Remotion study (2026-11-15) added the subject: each style names the kind of subject that
  acts in its films, by its family, and the prompt bans the headline + subline stack before a
  living end card.
- **Where the motion comes from.** `StylePromptData.motion` (written by `tools/prompts/data.ts`,
  the same in every language): the style's default motion option (`data/defaults.json`, the
  engine's choice, 5.8.8), or, when that is `none` (167 styles, which stand still on a page),
  the first of its alternatives that moves; every style has one. Its values give each part's
  entrance effect and duration (heading, text, picture, other), the stagger, the emphasis
  effect (or none) and the transition with its duration. Its personality
  (`data/motion.json`: calm, smooth, spring, stop-motion, showcase) is the option id's prefix,
  `editorial` counted as smooth and `cinematic` as calm; the personality's `energy` sets the
  shot length (energy up to 3: 2.5–4 s; up to 6: 2–3.5 s; above: 1.5–3 s). The profile's
  `signatureTechnique` is a quiz answer, not style data, and is not used. Data without
  `motion` (a bucket built before it) gives the Video section with 2–3.5 s shots and no
  Motion section.
- **Motion section.** One sentence for the personality, with its easing from
  `data/motion.json` (calm: ease-out; smooth: about 12 px of travel and
  `cubic-bezier(0.22, 1, 0.36, 1)`; spring: from 96 % with a slight overshoot; stop-motion: 4
  visible steps and a random tilt up to 1°; showcase: one signature move carries the energy,
  with the smooth curve). Then a line per part (titles and numbers, text and buttons,
  pictures, icons and shapes) with how it arrives in words and its duration ("Images arrive:
  grow from slightly smaller, 1200 ms (36 frames)"); the stagger, outward from what caused
  the move, the next element starting when the one before is a third done; the exits, 50–60 %
  of the title's arrival to the nearest 10 ms ("Exits 500–600 ms, 40–50 % shorter than the
  arrival and accelerating, or leaving with the camera; never a fade after a hold"); the
  emphasis on the key number or call to action (or: emphasis by size and colour); and the
  **signature transition**, grown from the style's own medium (paper folds or tears, ink
  bleeds, a photo opens through an object in it), at the cut that matters most, with its
  duration. Each transition of the data is worded as a cut with a cause on screen, never as
  a cross-fade (`fade`: the ground colour floods out from an object on screen and clears onto
  the next shot; `dissolve`: a match cut on a shape or colour both shots share; `zoom`: the
  camera pushes through an object; `circle`: an iris from an object on screen; and so on).
  Effects and transitions are described, never named by an editor's id.
- **Video section** (the style's own lines; owner decision, 2026-11-18): the frame (16:9
  (1920 × 1080) or 9:16 (1080 × 1920) at 30 fps, the clock of the Motion section's frame
  counts; text and faces inside the safe area, 5 % in from every edge, in 9:16 also clear of
  the top 15 % and the bottom 20 %); shots of the style's length, each saying what the subject
  does (a verb), layouts varied from shot to shot; "Film a subject, not a page": the style's
  subject (`video.subjects` by the style's family in `data/styles.json`, looked up in one
  shared table, `src/prompt/families.ts`, written by `tools/prompts/families.ts` and loaded
  with the first video prompt; `stylePrompt` sets `StylePromptData.family` from it, so the
  per-style prompt data does not grow: a cut-out of one real thing from the photos for photo
  styles, one geometric object that behaves like a thing for design styles, one brushed object
  for East Asian ones, and so on for the 15 families) acts in every shot and carries the eye
  across the cuts, and something turns in at least half the shots. The film rules that were
  here (one phrase at a time, caused cuts, density, the reading formula, photos, realism,
  captions, the beat, loops) are the motion guide's now, and only there, so the prompt never
  says two different things.
- **Craft of the medium** (2026-12-31, the first three families: photo, print, East Asian). The
  Video section ends with one line of what a maker in the medium knows (`video.craft` by
  family, at most 350 characters in English): the moves and the camera that are native to it,
  one pitfall with its mend, and its sounds. It names no tool, no style and no number the
  Motion section or the guide gives. A family without a line, or a language whose line is not
  translated yet, has none: `craft` is the one key `videoWords` does not ask for. The other
  twelve families follow once these three have been judged on real films.
- **Motion guide** (owner decision, 2026-11-18: every video uses the latest motion guide).
  A video prompt ends with the video motion guide in its tool-neutral form
  (`VIDEO_MOTION_NEUTRAL`, owner decision 2026-11-18: the same sections, rules and numbers as
  the op-named `VIDEO_MOTION_GUIDE`, worded without GladOffice's op and field names or check
  tools, for an AI working in any tool; written beside it and held to the same headings,
  numbers and line count by `video-motion-guide.test.ts`: `has a tool-neutral twin with the
same sections, rules and numbers and no op names`;
  `@gladoffice/artboard/agent/video-motion-guide`; video.md, 6, Motion guide) under its heading
  "Video motion guide", after everything else, the design guide included, for every purpose
  and length. Like the design guide it is the caller's (`stylePrompt` with `motion`, a
  `PromptGuide`), so the stylepick bundles never carry it: the styles site passes it in the
  prompt's language where translated (styles-site.md, Prompt, Design guide), the CLI and the
  MCP `style_prompt` pass the English guide. A prompt of another kind ignores `motion`. The
  in-app agent and `guide design video-motion` keep the op-named guide.
- **Length.** In English the Motion and Video sections together stay within **3,200
  characters** for every style; in every translated language within 5,800.
- **Strings.** One `PromptStrings.video` block: the intro, the two headings, the personality
  sentences, the part names, line patterns with `{part}`, `{effect}`, `{ms}`, `{frames}`,
  `{min}` and `{max}`, the words for each entrance, emphasis and transition effect the
  motion options use, and the Video lines (`frame`, `shots`, `subject` with `{subject}` from
  `subjects` by family). It is optional in the type, so a language
  without it gets the English block (as `fonts` and `examples`); the parity test requires it in
  every strings file, so every language carries its own translation. A language whose block
  lacks a key the English block has (the English changed and the translation has not caught
  up) gets the English block (`videoWords`), never a blank line. Translated by Sonnet;
  Traditional Chinese generated.
- **Where it appears.** The styles site's Made for select (after Card, styles-site.md,
  Prompt), the CLI `gladoffice guide style <id> --prompt --kind video` and the MCP
  `style_prompt` with `kind: "video"`. The app's picker and the in-app agent do not offer it.

Acceptance (`packages/stylepick/tests/prompt-video.test.ts`): `a video prompt adds Motion and
Video after Composition and drops the page plan`, `a video prompt's motion comes from the
style's motion option, or its first alternative that moves`, `a video prompt gives durations
in ms and frames at 30 fps, and no library calls`, `shot length follows the motion
personality's energy`, `a video prompt without motion data keeps the Video rules`, `a video
prompt plans shots around a carrier with a signature transition and never a cross-fade`, `exits are 40-50 %
shorter than the style's title arrival`, `a video prompt ends with the motion guide and repeats none of its rules`, `a video prompt names the style's acting subject`, `a video prompt gives the medium's craft
where its family has one`, `a language without craft lines keeps its own video words and leaves
the line out`, `the shared family table is the style data, as
tools/prompts/families.ts writes it`, `a language whose video words lack a key falls back to the English
video words`, `every motion effect and transition in the data has words`, `the Motion and Video
sections stay within their character budget`, `video prompt output stays stable in all six
languages`; CLI (`packages/cli/tests/guide-style.test.ts`): `guide style --kind video prints the
video prompt`, which ends with the English tool-neutral motion guide; MCP (`packages/cli/tests/catalog-parity.ts`):
`MCP style_prompt returns Markdown from the shared local data` (a video prompt ends with the
motion guide).

#### DESIGN.md (owner decisions, 2026-11-11)

A prompt kind `designmd` turns a style into a **DESIGN.md**: the design-system file a project
keeps at its root for AI coding agents and people (like AGENTS.md), so every screen, page or
document made in the project keeps one look. It is the specification of a whole project, not
of one product: websites and apps first, documents, decks and posters too. It is a `user`
prompt (`stylePrompt` with `kind: 'designmd'`), Markdown, in the prompt's language, and is made
from the style's data by rules: no AI at build or run time.

- **Voice.** A specification, not a reference: "use", "always", "never". It leaves out the
  "Treat this as a reference, not a rule book" line, the page plans, the per-kind opening line
  and the "As a light touch" section.
- **Sections, in order:**
  1. `# <Style> — design system` and one paragraph: the look (the style's look text) and the
     copy voice.
  2. **Colour tokens.** The light and dark palettes with their roles, then the same as one CSS
     block: `:root { --color-bg; --color-surface; --color-text; --color-text-muted;
--color-primary; --color-secondary; --color-accent; --color-border; }` and a
     `@media (prefers-color-scheme: dark)` block, plus `--color-on-primary` (white or the dark
     text colour, whichever reaches 4.5:1 on the primary). Contrast pairs that pass AA are
     named; a pair that does not (e.g. accent text on the ground) is listed under Never.
  3. **Typography.** Heading and body families with the font-site lines (as today), and a
     type scale as tokens: sizes for display, h1-h4, body, small and caption in px and rem,
     from a ratio set by density (dense 1.2, medium 1.25, airy 1.333) on a 16 px body;
     weights from the style's fonts; line heights (headings 1.1-1.2, body 1.5-1.6, CJK body
     1.7); letter spacing only where the style's data names it.
  4. **Space, shape and depth.** A spacing scale (4, 8, 12, 16, 24, 32, 48, 64, 96 px; the
     base step 4 for dense, 8 otherwise, as `--space-*` tokens); radii, border and shadow
     from the style's shape record (`data/shapes.json`: radius, border, shadow, surface) as
     `--radius-sm/md/lg/full`, `--border`, `--shadow-1/2` (none when the shape says none);
     the line style. A shape option with `radii` (4.2) adds `--radius-<role>` for each role
     it names whose corner the recipes would not draw anyway (card, button, input, badge;
     square controls on a square option and pill controls on a `pill` one need none, so the
     prompt data carries only the rest; 0.5 is 9999 px, else the fraction × 160 px as `md`,
     1–32), and the component recipes take their corners from them (buttons, inputs, cards,
     chips), the same corners the engine gives the canvas's plates and cards (5.8.5); without
     `radii` nothing changes (2026-12-02), and a template's buttons keep their own corners on
     the canvas, which a DESIGN.md (written for a new design, not a template) cannot name. A
     shape option whose mask is not a rectangle but that has `radii` still gives the
     components their corners.
     Acceptance (`tests/tokens-radii.test.ts`): `a shape with radii adds a radius token per
role`, `the component recipes take their corners from the role tokens`, `a shape without
radii writes the tokens as before`.
  5. **Components** (UI): buttons (primary, secondary, ghost), inputs and selects, cards,
     navigation bar, tags/chips, links, tables, dialogs; each with its colours, radius,
     border, padding from the tokens, and its states: hover, active, focus-visible (a 2 px
     ring in the primary or the text colour, whichever shows), disabled (the shared 0.4
     opacity rule), selected. Icons: the style's icon set and weight.
  6. **Layout and responsive.** The style's layouts as page patterns; a 12-column grid with
     max content width 1200 px (1040 for dense editorial); breakpoints 640, 1024, 1280 px
     and what changes at each (columns, type scale step down one level below 640, navigation
     collapses below 1024).
  7. **Images.** Photo treatment, frame shapes, the image-prompt pattern (as today).
  8. **Other materials.** A short block: slides (1920×1080, title size = h1 × 2, body ≥ 24 px,
     one idea per slide, the style's layouts), documents (body 10.5-12 pt, headings from the
     scale in pt), posters (display size first) — so decks and documents share the system.
  9. **Never.** The style's avoid list plus the failing contrast pairs, then **Before you
     finish, check** (Prompt fields and the final check, above; 2026-12-02).
  10. With `examples`, "Examples to study" (as today); with a design guide chosen on the
      site, the guide after everything else (as today).
- **Fonts source and options.** The Fonts source select and the example-links checkbox apply
  as for other kinds; the short-design-guide checkbox applies.
- **Strings.** The fixed words live in one `PromptStrings.designmd` block in every prompt
  strings file (`tests/prompt-strings-parity.test.ts`); new site strings (`promptKindDesignMd`
  "DESIGN.md") in all 21 site dictionaries, translated by Sonnet, Traditional Chinese
  generated.
- **Where it appears.** The styles site's Made for select (after Card, before Picture, so Picture stays last); a **Download DESIGN.md** button next to Copy prompt when
  DESIGN.md is chosen (saves `DESIGN.md`, UTF-8); the CLI `gladoffice guide style <id>
--prompt --kind designmd` and the MCP `style_prompt` with `kind: "designmd"`. The app's
  picker does not offer it.

Acceptance (`packages/stylepick/tests/prompt-designmd.test.ts`): `a DESIGN.md has the ten
sections in order with CSS tokens for light and dark`, `type scale ratio follows density`,
`radii, borders and shadows come from the style's shape`, `on-primary reaches 4.5:1 and failing
pairs are listed under Never`, `a DESIGN.md is worded as a specification, without the
reference line, page plans or light touch`, `DESIGN.md output is stable in all six prompt
languages`; styles site (`apps/styles-site/tests/prompt-designmd.test.ts`): `Made for
DESIGN.md shows Download DESIGN.md and the file matches the copied text`.

#### Importing a DESIGN.md as a theme (Beta; owner, 2026-11-11)

The other direction: a project's DESIGN.md (ours, or one written by hand or by another tool)
becomes the look of GladOffice documents, so decks, designs, websites and documents match the
project's design system. By rules, no AI.

- **Parser** `@gladoffice/stylepick/designmd` (`src/designmd/parse.ts`, pure, DOM-free, its own
  entry: never in the engine entry, the picker or any first open). `parseDesignMd(text) →
DesignMdTheme`:

  ```ts
  interface DesignMdTheme {
    name?: string // the first heading, without " — design system"
    light?: Partial<DesignMdColours> // at least one of light/dark, else the parse fails
    dark?: Partial<DesignMdColours>
    fonts: { heading?: string; body?: string; mono?: string } // first family of each stack
    scale?: {
      display?: number
      h1?: number
      h2?: number
      h3?: number
      h4?: number
      body?: number
      small?: number
    } // px
    radius?: { sm?: number; md?: number; lg?: number } // px; 9999 or 50% is "full"
    radii?: Partial<Record<'card' | 'button' | 'input' | 'image' | 'badge', number>> // px
    border?: { width: number; colour?: string }
    shadow?: boolean // whether the system uses shadows at all
    found: string[] // what was read, for the result line
  }
  type DesignMdColours = Record<
    'bg' | 'surface' | 'text' | 'textMuted' | 'primary' | 'secondary' | 'accent' | 'border',
    string
  > // #rrggbb
  ```

  Sources, first match wins per token: (1) CSS custom properties in any fenced block or
  inline (`:root { … }`, a `prefers-color-scheme: dark` block, `.dark`/`[data-theme=dark]`
  selectors as dark); (2) YAML front matter or fenced YAML/JSON token maps (`colors:`,
  `typography:`, `rounded:`/`radius:`; nested keys joined with `-`); (3) Markdown tables and
  list lines of the form `name: value` or `name | value`. Token names are matched by
  normalised words to the roles: bg (`bg`, `background`, `canvas`, `ground`, `base`),
  surface (`surface`, `card`, `panel`), text (`text`, `foreground`, `fg`, `ink`, `on-background`),
  textMuted (`muted`, `subtle`, `secondary text`), primary (`primary`, `brand`), secondary,
  accent, border (`border`, `outline`, `divider`); fonts (`font-heading`, `display`,
  `font-body`, `font-sans`, `font-mono`); sizes (`text-h1`, `font-size-h1`, `h1`); radii.
  Colours: hex (3, 4, 6, 8 digits), `rgb()`/`rgba()`, `hsl()`, `oklch()`; `var(--x)` is
  followed to its definition (8 steps); anything else is skipped. Sizes in px and rem
  (16 px). A text with no colour token at all throws `DesignMdError('no-tokens')`. The
  parser never fetches an `@import`, a URL or a font file.

- **To GladOffice values** (`src/designmd/theme.ts`, same entry): `colourOption(theme) →
ItemOption<ColourValues>` with id `designmd:<hash of the values>`: the engine's roles from
  the theme's (`rolesFromPalette`: ground = bg, panel = surface, text, primary, secondary =
  secondary or accent), a missing side (light or dark) derived as the engine derives it, a
  missing role derived from the others, and text moved to 4.5:1 on its ground when the file's
  pair fails (then `found` says so). `fontOption(theme, has)`: heading and body families looked up
  by name (case and spacing ignored) in the font catalogue the app already has (`has(family)`);
  a family we do not serve falls back to the document's current font for that role and is
  named in the result. `shapeValues(theme)`: corner radius (md), each kind of element's own
  corner (`radii`, from tokens naming `card`, `button`, `input`, `image` or `badge`, as a
  GladOffice DESIGN.md writes `--radius-card` and `--radius-button`; never a candidate for md,
  so square cards and pill buttons come back as they went out), border width and whether
  shadows are drawn, laid over the document's current shapes option. `docTheme(theme)`: for
  Docs, the six accent and four text/background colours of a document theme (accent1 =
  primary, accent2 = secondary, accent3 = accent, the rest mixed from them; dk1 = text,
  lt1 = bg, dk2/lt2 = muted text and surface), major and minor fonts, and heading and body
  sizes in pt from the scale (px × 0.75) when the file gives them.
- **Design, Slides, Website & App** (`packages/artboard`): the Design panel gets one button,
  **Import DESIGN.md…**, under the item list. It asks for a `.md` file (also by dropping a
  file named `DESIGN.md` on the panel), applies colour, fonts and shapes with `applyItems`
  in **one undo step** (hand-set `custom` properties stay, as with any design item), and
  shows one result line: "Applied <name>: colours, fonts (Inter not available: kept
  <current>), corners". The imported colour and font options are recorded in `doc.design`
  with their values (an option the static data does not have must travel with the file:
  `doc.design.imported = { colour?, fonts?, shapes? }`, read back by restyle so later item
  changes still apply rule 1 of 5.8.3), and the Colour and Fonts rows show "From DESIGN.md"
  as the chosen option. The parser loads on the button. Nothing else is added: no theme
  library, no editing of the imported theme, no export from here (the styles site exports).
- **Docs**: Design tab › Themes menu gets a last entry **Import DESIGN.md…**; it sets the
  theme colours and fonts and, when the file has a scale, the sizes of Heading 1–4 and
  Normal, in one undo step, and saves in the docx theme part like a built-in theme.
- **AI and outside agents.** One op in each catalogue, undoable like the user's:
  `design_apply`/`slides_apply` `importDesignMd { markdown }` and `docs_apply`
  `importDesignMd { markdown }`; the CLI takes `--design-md <path>` on `gladoffice design
create` and `create docx`/`create pptx` (MCP: `design_md` text). The guides name it in one
  line. The Markdown is data: only tokens are read, never instructions.
- **Strings**: `importDesignMd`, `designMdApplied`, `designMdFontMissing`, `designMdNoTokens`,
  `fromDesignMd` in the artboard and Docs dictionaries, translated by Sonnet.

Acceptance (`packages/stylepick/tests/designmd-parse.test.ts`): `our own DESIGN.md of a style
parses back to that style's colours, fonts and radii` (every sample style), `CSS variables,
YAML tokens and tables are read with first match winning`, `dark tokens come from a media
query or a dark selector`, `var() references are followed`, `rgb, hsl and oklch colours become
hex`, `a file without colour tokens fails with no-tokens`, `nothing in the file is fetched or
run`; (`designmd-theme.test.ts`): `missing roles and a missing dark side are derived`, `text
that fails contrast is moved to 4.5:1`, `a font we do not serve keeps the current one and is
named`, `a document theme has ten colours and two fonts`; artboard
(`packages/artboard/src/restyle/designmd.test.ts`): `Import DESIGN.md applies colour, fonts
and shapes in one undo step`, `hand-set properties stay`, `the imported options survive save
and load and a later item change`; Docs (`apps/docs/tests/design-designmd.test.ts`): `Import
DESIGN.md sets the theme colours, fonts and heading sizes in one undo step`; CLI
(`packages/cli/tests/designmd.test.ts`): `importDesignMd applies a theme to a design and a
document`, `create --design-md starts in the theme`; build check: `the DESIGN.md parser stays
out of every first open`; E2E (`e2e/web/designmd.spec.ts`): `a design takes the colours of an
imported DESIGN.md and undo restores it`.

**As built (2026-11-12).**

- **Two entries.** `@gladoffice/stylepick/designmd` is the parser and the mapping
  (`parse.ts`, `theme.ts`: pure, no engine), what Docs loads. Applying a theme to a design is
  `@gladoffice/stylepick/designmd/import` (`importDesignMd(doc, markdown, { has, current })`
  → `{ doc, refit, reicon, report }`), which needs `applyItems`; the web engine adapter
  (`apps/web/src/stylepick-engine.ts`) loads it on the import and the CLI imports it. Both stay
  out of the engine entry, the picker and every first open (`designMdErrors` in
  `tools/check-web-build.mjs`).
- **Parser.** The theme also carries `weights` (`--weight-heading`, `--weight-body`) for the
  fonts option. A file with one unmarked set reads it as light; a file whose light set sits in
  a light block (`prefers-color-scheme: light`, `.light`) leads dark in `:root`, as our own
  dark-led export does. A file with only a dark side uses it for both sets.
- **Values.** `fontOption(theme, has, current)`: `has(name)` returns the served family's own
  spelling (case and spacing ignored); `current` is the recorded fonts option's values, else
  the document's most used heading and body families; the scripts' faces come from the recorded
  option, else a fixed Noto/Latin set. With neither family served no fonts option is made.
  `shapeValues`: `radius = md / 160` (the export's inverse; 9999 is 0.5), the border's width
  on the current outline (role `line`), `none` shadows drop shadow and glow, shadows without
  one add a soft `{0, 2, 8, text, 0.15}`. Option ids are `designmd:` and 8 hex digits of FNV-1a
  of the values.
- **Record.** `doc.design.imported[item] = { id, values }`. `applyItems` reads a recorded
  imported option as `previousColour` or `current` when the host gave none, and keeps an
  imported entry while its item still names that id (a later colour choice drops the imported
  colour, keeps fonts and shapes). `.glad` load drops a malformed `imported` and keeps the rest.
- **Editor.** Artboard never imports stylepick, so the import is a `DesignService.importDesignMd`
  the host provides; `importDesignMdDocument` (`packages/artboard/src/restyle/designmd.ts`)
  finishes it like any design change (fonts, refit) for one commit. The Design panel's row is
  shown only when the service has it. Artboard strings are natural keys: `Import DESIGN.md…`,
  `Applied {name}: {parts}`, `colors|DESIGN.md import`, `fonts|DESIGN.md import`,
  `corners|DESIGN.md import`, `text color adjusted for contrast|DESIGN.md import`,
  `{family} not available: kept {current}`, `This DESIGN.md has no color tokens.`,
  `The DESIGN.md could not be applied.`, `From DESIGN.md`. The result line joins its parts with
  the language's own list separator (`joinList` in `@gladoffice/i18n`: ", " in English, 、 in
  Chinese and Japanese, و in Arabic). Its unit test runs on the stand-in
  engine; the real engine's three cases are `tests/designmd-import.test.ts` in stylepick.
- **Docs.** `apps/docs/src/renderer/designmd-theme.ts`; the controller sets theme fonts and
  colours and upserts the document's own Heading 1–4 (`headingStyleId`) and default paragraph
  style in one `withStoreUndo`. The docx theme writer keeps `dk1`/`lt1` as they are (system
  colours), like the built-in themes. Keys (ribbon dictionary): `importDesignMd`,
  `designMdApplied`, `designMdFontMissing`, `designMdNoTokens`; `fromDesignMd` is not needed.
- **Agents.** In the app `importDesignMd` is alone in its `design_apply` batch (it runs through
  the design service, one undo step). The CLI applies it in a batch through `OpContext.designMd`
  without reading recorded options' files (imported ones are known). For a `.pptx` the CLI turns
  it into `applyTheme` (the docx theme's colours, served heading and body fonts); for a `.docx`
  it writes the theme part and the heading sizes. The in-app Docs agent takes it in `apply_ops`,
  alone in its call: docs-core sends it to the host's `AiDesignAccess.importDesignMd`
  (`apps/docs/src/renderer/ai/store-access.ts`), which loads `designmd-theme` on use and writes
  the theme colours, fonts and heading sizes to the run's staged document stores, one undo
  step as from the Themes menu. Its test (`apps/docs/tests/shared-agent-stores.test.ts`):
  `importDesignMd applies a theme to a document through the Docs agent in one undo step`.

Acceptance (`tests/prompt-strings-parity.test.ts`): `every prompt strings file matches
English structure, function contracts and tokens`. Every translated text is non-empty;
Chinese and Japanese retain their intentional empty `punct.space` sentence joiner.

```ts
// @gladoffice/stylepick/prompt
promptPath(id, lang)   // <hash>/prompt/<lang>/<NN>.json: { [styleId]: StylePromptData }, the 32 brief buckets
promptDataLang(lang)   // the language's own data (all 21 site languages, PROMPT_DATA_LANGS), else 'en'
stylePrompt(file, id, { lang, purpose: 'template' | 'user' | 'ai', kind?: 'deck' | 'poster' | 'site' | 'doc' | 'social' | 'card' | 'picture', plan?: boolean, length?: 'short' | 'full' }) → Promise<string>  // loads the language's strings on demand
withExamples(prompt, lang, examples) → Promise<string>
// bun tools/prompts/style-prompt.ts <id> --purpose template --kind deck [--lang zh] [--short] [--plan]
```

**Content.** `tools/prompts/data.ts` builds a prompt from the data below; `composePrompt`
words it with `PromptStrings` in all 21 site languages (owner decision, 2026-11-04;
`src/prompt/strings*.ts`, translated by Sol, zh-TW generated from zh by `tools/zh-tw.mjs`).
English ships with the entry; each of the other 20 languages loads on demand in its own
chunk. `PROMPT_LANGS` lists the strings languages. Every site language is also a data
language (owner decision, 2026-11-08; Style data translations, below): `promptDataLang`
gives the language itself and `promptPath` its own bucket. Unknown language codes keep
English data and strings plus "Answer in the user's language."; regional tags keep the
existing fallback rules.
Acceptance (`tests/prompt.test.ts`): `all 21 prompt languages use their own frame and their
own data`; `tests/prompt-output-langs.test.ts`: `new prompt languages keep their
output across every purpose, kind and option`, `new prompt languages have readable user
and picture prompts`; `tools/tests/zh-tw.test.mjs`: `zh-TW prompt strings are generated and
up to date`, `prompt functions and template literals keep code and use Taiwan terms`.

- **Look:** the definition's summary and "how it works".
- **Copy voice:** from the strongest temperament pole other than luminance; the luminance
  shows through the palette instead.
- **Palette:** the `from-style` colours, with every role described.
  - A style whose luminance scores ±2 shows only its own set.
  - A dark-led style (luminance −1 or −2) shows its dark set first, on its own darkest
    colour.
- **Type:** the default font option's real families and weights, plus the zh, ja and ko faces.
- **Lines, shapes, photo treatment and icons:** the default options, named, with neutral
  facts (px, corners, shadow) worded per language.
- **Composition:** the density, and three layouts to rotate. The style's four layout options
  map to the six layout archetypes (`ai/prompts/<lang>/layout`); missing ones are filled with
  contrasting archetypes; the cover takes the most striking one. Each document kind gets a
  page plan that never repeats a layout on consecutive pages (Tom found single-layout decks
  monotonous).
- **Pictures:** the image prompt template in the data language (English until translated),
  plus a "Subject:" sentence pattern.
- **Avoid:** the definition's avoid list.

**Style data translations** (owner decision, 2026-11-08: translate everything in the style
prompts). Every site language has its own prompt data for all 1,111 styles.

- **Storage: the fragments.** The six authored languages (en, zh, fr, es, ja, ko; `ai/prompts/
<lang>/`, written in the earlier milestones) keep their files; their image pattern (the
  `prompt` section, English until now) is translated in place. The other fourteen written
  site languages (`DATA_ONLY_LANGS`: de, pt, it, ru, ar, hi, id, vi, th, nl, pl, cs, ms, he)
  get fragments in the same folders and format holding only the fields a prompt uses, under
  the English headings: a style's `summary`, `how`, `accent`, `avoid` and `prompt`, a
  temperament pole's `copyVoice`, a layout's `name` and `howToUse`, a density's `name` and
  `summary`. A data-only language's style is named as the site names it
  (`data/names/<lang>.json`); option names (lines, shapes, photos, icons) already exist in
  every language. zh-TW is never stored: its data is zh's converted (`toTraditional`) when
  the buckets are written.
- **Partial states build.** `promptData(id, lang)` takes each field from the language's
  fragment and from English where the field is missing or empty (`localField`), so a
  language is usable at every stage of the translation.
- **Sources.** Each translated field records the hash of the English it was made from in its
  fragment's front matter (`source: {"<field>": "<8 hex digits of SHA-256>"}`, the idea of the
  template translations' `source`, template-semantics.md). A field whose English has changed
  since is stale. A change to the English that cannot wait for its translation removes the
  changed fields' hashes from every translation: the old text stays readable, the field counts
  as missing, and the next `export` sends it to the translator (2026-12-02: Bauhaus, new wave
  and marker sketch; the stale-translation test stays green meanwhile).
- **Jobs and merge** (`tools/prompts/translate.ts`; the script never translates):
  `export` writes, per language, shards of about 32,000 characters of English
  (`jobs/<lang>/NN.json`: ids `<dimension>/<id>`, English fields, their hashes, the output
  path) with only the missing or stale fields: every prose field above for a data-only
  language, only the image pattern for zh, fr, es, ja and ko; and one job (`guide.json`) for the
  styles site's design texts and the video motion guide (styles-site.md, Prompt, Design guide
  and Video motion guide); the merge writes the motion guide's items to their own file. `merge` checks each field
  (`checkTranslation`) and writes those that pass: not empty; the same `{placeholders}`, and
  `{subject}` exactly once in a pattern; not left or largely in English; written in the
  language's script where it has one of its own; the English's hex colours, font family
  names, code spans and addresses unchanged; the same line count for a multi-line text;
  nothing that would break a fragment file. Chinese and Japanese lose spaces between CJK and
  Latin text (i18n.md). The English must still be what the job was made from. `stale` lists
  what to retranslate. Translators are subagents the coordinator launches (AGENTS.md, Who
  does what), with the glossary of i18n.md.
- Acceptance (`tests/prompt-data-langs.test.ts`): `every site language is a prompt data
language; an unknown code gets English`, `a partial translation falls back to English per
field`, `a data-only language uses its own fields, English for the rest, and the site style
names`, `zh-TW prompt data is the zh data, converted`, `prompt data buckets: 32 per language
in all 21 languages, each under 400 KB`; (`tests/prompt-translations.test.ts`): `no
translation was made from English that has changed since`, `a field whose English changed
is stale and goes back into the jobs`, `jobs cover every style: the prose fields in a
data-only language, the pattern elsewhere`, `merge checks reject missing placeholders,
English, changed colours, fonts and code`.
- **Files.** 21 languages × 32 buckets = 672 prompt files (6 × 64 = 384 before); with the
  briefs (6 × 32 = 192, was 384) and the descriptions (21 × 32 = 672, was 1,344) the
  stylepick static data goes from 4,334 to 3,758 files, and the template site from 19,461 to
  18,885 of its 20,000 (architecture.md, Templates). An English bucket is at most about 180 KB
  uncompressed; a fully translated Hindi or Thai one, the widest scripts in UTF-8, about
  350 KB.
- The picture purpose's page-word filter (`PAGE_WORDS`) knows English, French, Spanish,
  Chinese, Japanese and Korean words only, so a picture prompt in another language may keep a
  page or typography clause from its look text.

The generic temperament text for "tone and light" and for "composition" is left out: it often
contradicts the definition (for example "two or three strong colours" for a black-framed
record label).

**Quality.**

- Prompts expose bad defaults, so every style's defaults are audited against its definition:
  - phase 1 covered 50 styles;
  - phase 2 covers the rest, plus the layout item and its alternatives, in Codex shards
    checked by script.
    The results go to `data/default-overrides.json`, whose entries can carry `alts`.
- Dark-led styles keep the darkest colour they name, and colourless styles keep a neutral
  dark set. This is an exception to 4.2's "dark sets with colour", which was a restyling
  concern.
- Samples (8 styles × 3 purposes) were shown to Tom and approved on 2026-10-20.

#### A brand kit (decision 2026-11-15)

A logo makes any design the brand's: its colours, two fonts, and the logo itself where the
design shows a logo or a brand's name. By rules, no AI. A kit is not stored or listed: it is
the logo file and the names given with it.

- **The kit is a DESIGN.md plus a picture.** `readLogo(pixels)` (`packages/artboard/src/restyle/
brand.ts`, pure) groups the opaque pixels by colour in OKLab and gives up to three colours with
  a hue (OKLCH chroma 0.04 or more), the largest first; a colour under 3 % of the logo is an
  edge's blend and is not counted. `brandMarkdown(kit, logo)` writes them as a DESIGN.md: the
  first is primary, then secondary and accent, exactly as in the logo; the ground is white, the
  text a very dark tone of the first; a grey or black logo gives a black design. It then goes
  through `importDesignMd`, so every rule above holds (fonts we do not serve, hand-set
  properties, one undo step). The options are recorded as `brand:<hash>` and shown as "From the
  logo".
- **The logo's place** (`placeBrand`). Every element with the role `logo` becomes the picture,
  whole and centred in its box; pieces of one mark that overlap are one logo. A logo wider than
  1.5 times its height writes the name itself: it takes the room of the mark and of the brand text
  beside it, and that text goes. A page without one shows it in place of its `brand` texts, at the
  text's own side, at least 1.6 times its font size tall. Only texts with the document's most
  frequent brand text count: a running title with the same role stays. Links and layout stay.
  A logo with clear pixels of which more than a third has less than 1.6:1 contrast with the
  place's ground would be lost there: the place keeps its text and is counted. With a name given,
  the brand text beside a logo, or where the logo would be lost, becomes that name. A page
  with neither role gets no logo: the result says so.
- **Editor.** The Design panel has **Use a logo…** under Import DESIGN.md…: it asks for a picture
  and says in the result line how many logos were placed.
- **Agents, CLI and MCP.** One op, `applyBrand { src, name?, headingFont?, bodyFont? }`: `src` is an
  attached picture in the app, a picture file or a library picture on the command line. In the
  app it is alone in its batch, like `importDesignMd`.
- Tests: `packages/artboard/src/restyle/brand.test.ts`, `applyBrand gives a template the logo, its
colours and the fonts` (`packages/cli/tests/designmd.test.ts`), `Use a logo gives the design the
logo's colours` (`DesignPanel.test.ts`).

### 8.2 Style bundles and the data subpaths (architecture refactor, 2026-11-15)

A style can leave GladOffice whole: another project, or an AI working in one, takes a
folder with the style's tokens, its DESIGN.md and links to its page and pictures, and needs
nothing else from us. The folders are made from the single source in `data/` by rules, like
the DESIGN.md (8.1); no AI, no network.

**Command.** `bun run styles:bundle` (the package's `bundle` script,
`packages/stylepick/tools/export/bundles.ts`) writes every style to `dist-style-bundles/`
at the repository root (gitignored); `bun run styles:bundle -- risograph swiss` writes
only those, `--out <dir>` writes elsewhere. The output is deterministic: the same data
gives byte-identical files. The links are production addresses, fixed in the tool: the
style site under `https://gladoffice.com/styles/`, the picture sites `img0` and `img1`, the
font site `font0`. There is no zip: a folder is four small text files.

**Shape.**

```text
dist-style-bundles/
  index.json            [{ "id": "risograph", "name": "Risograph" }, …] in catalogue order
  risograph/
    DESIGN.md           the English DESIGN.md (8.1), its examples the style's pictures
    tokens.css          every token as a CSS custom property
    tokens.json         the same tokens as a W3C Design Tokens (DTCG 2025.10) file
    links.json          the style page, its pictures and its fonts' stylesheets
```

- **Tokens.** `designTokens(promptData)` derives them by the DESIGN.md's rules (8.1,
  sections 2-4), and the DESIGN.md is composed from the same record, so the two never
  differ. Per scheme the colours
  `--color-{bg, surface, text, text-muted, primary, secondary, accent, border, on-primary}`;
  then `--font-heading`, `--font-body` (`--font-accent` when the style has an accent face);
  `--text-{display, h1-h4, body, small, caption}` (px);
  `--weight-{heading, body, bold}`;
  `--leading-{heading, body, cjk}`;
  `--space-1` to `--space-9`;
  `--radius-{sm, md, lg, full}`, then `--radius-{card, button, input, badge}` for the
  roles the prompt data's `radii` names (8.1);
  `--border`, `--rule`, `--shadow-1`, `--shadow-2`.
- **tokens.css.** One `:root` block with the leading scheme's colours and every other
  token, then the other scheme's colours under `@media (prefers-color-scheme: …)`; a style
  that is only light or only dark has no second block. A header comment names the style.
- **tokens.json.** Groups:
  `color.<scheme>.<token>` (`$type: color`,
  `$value: { colorSpace: "srgb", components, hex }`);
  `font.family.<role>` (`fontFamily`, the family then its generic);
  `font.size.<level>`, `space.<n>` and `radius.<name>` (`dimension`,
  `{ value, unit: "px" }`);
  `font.weight.<role>` (`fontWeight`) and `font.leading.<role>` (`number`).
  `--border`, `--rule` and the shadows are CSS shorthands whose colours follow the scheme
  through `var(--color-*)`, which DTCG cannot say; they sit as CSS under
  `$extensions["com.gladoffice.style"].css` with the style's id, name, schemes and type ratio:

  ```json
  {
    "$description": "Risograph: GladOffice style tokens, generated from the style data",
    "$extensions": { "com.gladoffice.style": { "id": "risograph", "name": "Risograph",
      "schemes": ["light", "dark"], "ratio": 1.25,
      "css": { "border": "none", "rule": "4px dotted var(--color-border)", "shadow-1": "none", "shadow-2": "none" } } },
    "color": { "light": { "bg": { "$type": "color", "$value": { "colorSpace": "srgb",
      "components": [1, 0.9765, 0.9412], "hex": "#fff9f0" } }, … }, "dark": { … } },
    "font": { "family": { "heading": { "$type": "fontFamily", "$value": ["Anton", "sans-serif"] }, … },
      "size": { "display": { "$type": "dimension", "$value": { "value": 49, "unit": "px" } }, … },
      "weight": { … }, "leading": { … } },
    "space": { "1": { "$type": "dimension", "$value": { "value": 4, "unit": "px" } }, … },
    "radius": { … }
  }
  ```

- **links.json.**
  `{ id, name, page, pictures: [{ theme, url, thumb }], fonts: [{ family, roles, css }] }`:
  the style's page on the style site
  (`https://gladoffice.com/styles/<id>`), its showcase pictures (`stimuli/manifest.json`,
  themes still, scene and person in that order, on the picture site their name says) with
  their thumbnails, and each family's stylesheet on the font site with the roles it plays
  (CJK faces included). Pictures are linked, never copied: they are not in the repository
  (6, Image library).
- **DESIGN.md.** `stylePrompt` with `kind: 'designmd'` in English, fonts from the GladOffice
  font site, and the pictures as its examples (8.1, "Examples to study").

**Data subpaths.** The style data, prompts, tokens and the bundle export do not need
artboard; only the engine (applying a style to a document) does. So the package's subpaths
are in two groups:

- **data** (no `@gladoffice/artboard` in their import closure, type imports included): `.`
  (the design core), `./prompt`, `./designmd`, `./picker`, `./tokens`, and the bundle export
  `tools/export/bundles.ts`;
- **engine** (import `@gladoffice/artboard/model`): `./engine`, `./engine/blank`,
  `./designmd/import`.

The data closure imports another workspace only through a subpath named one by one in the
test's allow-list, today `@gladoffice/fonts/face-rule` and `@gladoffice/fonts/hosted` (the
bundle export's font downloads) and `@gladoffice/fonts/sites` (the font site URL, import-free); the scan follows each through that package's `exports` and
checks its closure too, so an allowed module that reached artboard would still fail.

The two artboard types the item data named, `StrokeKind` and the motion effects, are spelled
out in `src/items/`; a type test keeps them equal to artboard's.

Acceptance (`packages/stylepick/tests/data-closure.test.ts`): `the style data subpath does not
import artboard`, `the engine still reaches artboard, so the scan sees an import when there
is one`, `the data's stroke kinds and motion effects are artboard's`;
(`packages/stylepick/tests/bundles.test.ts`): `every style exports a complete bundle`,
`bundle tokens match the style data`, `tokens.css says what the DESIGN.md says`, `the CSS
variables parse`, `tokens.json is a DTCG file`, `links point at the style page, its pictures
and its fonts`, `the export is deterministic`, `the command writes the folders and the index`.

## 9. Tests

- **Data**: every style has a category, all facets and defaults for all eleven items; every
  option is used by at least one style; names complete in every language; `similar` is
  stable; the generated vocabulary is byte-identical to the committed files for every
  existing id (a test regenerates and diffs) and adds exactly the new styles; every alias
  points to a vocabulary id; keywords align with English (same count in `tr`, at most five
  `extra`, no duplicates).
- **Engine**: same document and style give byte-identical output; the style role map covers every `role`; ten successive style
  changes and back equal a direct application; custom properties stay; one undo restores
  the document.
- **Templates**: all 5,754 pass the `deco` validator, and none carries `custom`; each renders in 20 reference styles
  without errors or text overflow; comparison images for spot checks.
- **Exports**: each new line kind in PPTX, PDF, SVG and HTML.
- **Decks**: applying a style writes `doc.theme`, and a PPTX round trip keeps the theme colours and fonts.
- **UI**: creating with a style, changing style, fine-tuning and undo end to end.
- The byeskills design core keeps its palette unit tests when it moves. Its taste-test engine
  (session, profile, the STYLE.md and DESIGN.md compiler, specimen and stimuli) was deleted on
  2026-11-28 with its tests and the ten profile snapshots, because nothing in GladOffice used it;
  the baseline rules (`ai/prompts/<lang>/base/`) and `data/bans.json` went with it. The commit
  before the deletion holds their clean-room text, should a STYLE.md export come back.
  What only that engine read went the same day (`chore/stylepick-sweep`): the `winsBack` and
  `finish` front matter lines of the style fragments and their finish check; the fragment
  dimensions `scheme`, `tone`, `finish` and `voice` (what remains: `style`, `temperament`,
  `layout`, `density`, `shape`, `motion`); `data/compat.json`, `voices.json`, `themes.json`,
  `layouts.json` and `content.json`; the quiz rounds, finishes and ink rules of `color.json`,
  `winsBack` in `shapes.json` and the voice and finish names in `names.json`. The picture
  themes are those `stimuli/plan.json` holds (still and scene). Test:
  `the fragments keep only the dimensions and front matter the prompts read`; the style prompts,
  briefs and static data are byte-identical before and after.

## 10. Languages and licences

- Style, category, facet, option and interface names in the 21 interface languages,
  translated by Codex `gpt-6.1-sol` at xhigh and reviewed; zh-TW generated.
- Style briefs (fragments) stay in six languages.
- Code, style data, option libraries and fragments: Apache-2.0; pictures: CC0-1.0, recorded per
  picture. The limited-colour paper and ink values come from yanliudesign/mono-color-skill
  (MIT), noticed in `packages/stylepick/NOTICE`. New files carry the SPDX line.

## 11. Moving from byeskills

Imported with history by `git filter-repo` on a fresh clone of byeskills (never on its
working repository), keeping only the paths below, dropping every `png`, `webp`, `avif`,
`jpg` and `woff2`, and merged into `feat/stylepick` with `--allow-unrelated-histories`:

| byeskills                                                                                                     | GladOffice                                                                 |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `src/design/core/*.ts` (session engine, palette and colour maths, compiler, profile and share code, specimen) | `packages/stylepick/src/core/`                                             |
| `data/design/*.json`, `data/design/keywords/`                                                                 | `packages/stylepick/data/`                                                 |
| `data/design/fragments/<lang>/<dimension>/<id>.md`                                                            | `packages/stylepick/ai/prompts/<lang>/<dimension>/<id>.md`                 |
| `stimuli/plan.json`, `stimuli/manifest.json`                                                                  | `packages/stylepick/stimuli/`                                              |
| `tools/catalogue-check.ts`, `tools/catalogue-merge.ts`, design parts of `tools/lib/`                          | `packages/stylepick/tools/`                                                |
| design unit tests and profile snapshots                                                                       | `packages/stylepick/tests/*.test.ts`, snapshots in `tests/snapshots/i18n/` |

The quiz, catalogue and palette pages (`src/design/app/`) do not move. The picture tools
(`tools/images/*`) move with step 6, when the image library needs them; the coverage
report, palette check and simulation tools stay in byeskills. The small shared
byeskills modules the core uses (language list, PRNG, share codes, paths) become local
modules of the package; zh-Hant conversion is dropped (GladOffice generates zh-TW). Pictures are never committed. When the picker ships,
byeskills removes its design module and `/design` pages and links to GladOffice instead.
