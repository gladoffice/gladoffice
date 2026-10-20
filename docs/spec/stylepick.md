<!-- SPDX-License-Identifier: Apache-2.0 -->

# Stylepick: visual styles for every document and template

Owner decisions, 2026-10-19 and 2026-10-20 (byeskills DECISIONS B42, B43; design talk with
Tom on 2026-10-20). A user picks a visual style when creating a document and can change it
at any time afterwards, with content filled in and own photos placed. A style sets the
colours, fonts, lines, shapes, layout tendency, motion, texture, ornaments, icons, charts
and photo treatment in one step; each of those eleven items can then be tuned on its own.
Every existing template works with every style.

The style catalogue (1,085 styles), palettes, prompt fragments, search keywords and
stimulus records come from byeskills (`~/githubprojects/glad-ai/byeskills`).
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
6. **Picture library** (section 6): records for the existing pictures (no new picture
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
  real estate, travel, nonprofit, personal), `complexity` (1 minimal … 5 ornate).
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
`{id, group, en, zh, byeskills}`, `aliases.json`, `i18n/<lang>.json` of
`{id: [label, ...terms]}`; zh-TW generated by `tools/zh-tw.mjs`) but is written by
`bun run stylepick:vocabulary` from `packages/stylepick/data/`: the catalogue, the 50
GladOffice-only ids (`gladoffice-styles.json`), the 25 per-language label lists
(`names/<lang>.json`, moved verbatim, plus the 28 styles added on 2026-10-19), the 261
aliases (moved verbatim) plus `post-impressionism` → `postimpressionism` (2026-10-20: the
GladOffice-only id duplicated the catalogue style's English name). The catalogue's own `name.en` and `name.zh` are the vocabulary's labels. New styles
get English names that collide with no existing style name or category id
(case-insensitively), since search matches on them. The category tree never renames the
English names of existing ids: the template search treats style words as hard, keyed on
those names.

## 4. Item libraries

Every option has an id, names in the 21 interface languages, the temperament and tags it
suits, and its PPTX fallback. Overview (sizes are first targets):

| Item              | One option holds                                                                                                                                                            | Size                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Colour            | Values for the colour roles (ground, surface, text, muted text, primary, accent, accent 2, line), light and dark sets                                                       | 408 palettes from byeskills, plus colours taken from the style's pictures |
| Font pairing      | Heading, body and accent family and weights; a family per script (Latin, Cyrillic, Greek, Arabic, Hebrew, Devanagari, Thai, CJK) from `packages/fonts`                      | about 300                                                                 |
| Lines and borders | Pattern, width rhythm, caps; for drawn kinds the wobble, pressure and texture parameters (hand-drawn, yarn, stitch, chalk, woodcut, brush, crayon, double, dotted, dashed…) | about 40                                                                  |
| Shapes and frames | Corner radius, shadow, outline, picture mask and border                                                                                                                     | about 30                                                                  |
| Layout            | Density, alignment, whitespace ratio, grid tendency; ranks templates, never moves elements by itself                                                                        | about 12                                                                  |
| Motion            | Entrance, emphasis and page transition sets, with a reduced-motion version                                                                                                  | about 15                                                                  |
| Texture           | Page grounds such as paper, cloth, grain, halftone, with strength                                                                                                           | about 30                                                                  |
| Ornaments         | Sets of corner pieces, dividers, stickers and borders, each piece tagged by kind                                                                                            | about 60 sets                                                             |
| Icon style        | Rendering parameters for the existing icon set: line, solid, duotone, hand-drawn…                                                                                           | about 8                                                                   |
| Chart style       | Colour use, line weight, grid, labels                                                                                                                                       | about 10                                                                  |
| Photo treatment   | Filter and tint for photos (masks and borders come from shapes and frames)                                                                                                  | about 30                                                                  |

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
  `src/core/palette.ts`), plus one generated option per style taken from its stimuli
  palettes (`from-style:<style id>`), written to `data/items/style-colours.json` by
  `tools/items/build-colour.ts`; the validator checks every style has one and every id in
  `defaults.json` exists. Text on ground at least 4.5:1, muted text at least 3:1.
- **Font pairing**: `{ heading, body, accent? }`, each `{ family, weight }`, plus
  `scripts: Record<Script, { heading, body }>` for zh-Hans, zh-Hant, ja, ko, arabic,
  hebrew, devanagari, thai, cyrillic, greek. Every family exists in `packages/fonts` with the
  subset its script needs. Built from the twelve byeskills voices (Latin and CJK families),
  the catalogue categories and the CJK style classes (`cjkStyles.ts`), proposed by script
  and reviewed by a model.
- **Lines and borders**: `{ strokeKind?, strokeStyle, strokeCompound?, strokeParams?,
width: { divider, border, ornamentLine, connector }, caps, role, glow? }`, written to lines
  and shape outlines by `deco` kind (§5.7 fields). `caps` (butt, round, square) is advisory:
  artboard has no stroke-cap field today (its `LineCap` is arrowheads), so `applyStyle`
  ignores it until one exists.
- **Shapes and frames**: `{ radius?, shadow?, glow?, outline?: { width, role }, mask,
imageBorder?: { width, role } }` (no `radius`: keep the element's own); `radius` as a fraction of the shorter side (written as `adjust.adj`
  on rounded rectangles and `radius` on images), `mask` one of the 19 `MASKS` or `none`,
  `shadow` a `Shadow`. Starts from the nine byeskills shapes.
- **Layout**: `{ density: 'sparse' | 'medium' | 'dense'; align: 'left' | 'center' | 'mixed';
whitespace: number; grid: 'strict' | 'loose' | 'free'; pictureShare: number }`. It never
  moves elements: it ranks templates against per-template layout features (density,
  alignment, whitespace, grid regularity, picture area), which the template build computes
  (contract addendum, §5.7).
- **Motion**: `{ entrance: { heading, text, picture, other }, duration: { heading, text,
picture, other } (ms), stagger, emphasis?,
transition: PageTransition, reduced }`, effects from `AnimationEffect`, `reduced` the same
  shape with fades only. From the five byeskills motion personalities, about three
  intensities each.
- **Texture**: `{ kind, scale, strength, role }` or none. Tiles are generated by stylepick as
  SVG or PNG data in the colour of `role` (no tint field is needed) and written to the
  page's `deco: 'texture'` element; kinds start from the eight `TEXTURES` and add grain,
  halftone, linen, kraft, risograph dots and others.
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
  colour, font size and marker need new fields (contract addendum).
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
score by closeness to the style's stimulus swatches, and the style's own palette
(`from-style:<id>`) is always the default colour. The best option is the default and the
next three are the alternatives; ties break by a hash of style and option id, so the result
is the same every run. No option is the default of more than a quarter of the styles (the
styles that lose least move to their next choice). The byeskills font compatibility table
is not used (only 12 of 300 pairings map to a byeskills voice). A model reviews the defaults
of the most used styles (by template `styles` counts); its expectations become tests
(`tests/items-defaults.test.ts`), and Tom spot-checks a sample.

### 4.4 Review sheets

Each library comes with a generated review sheet (one HTML page): every option drawn on a
small specimen in a few styles, so Tom judges lines, textures, ornaments, shapes, icons,
charts and colour as pictures, not as JSON.

## 5. Documents

### 5.1 Records

- `ArtboardDocument.style`: the style id, the option id of each item (tuned values
  included) and the data version, so older documents keep their values after the catalogue
  changes. No `style` means "As designed": the template's own values. A template's
  `styles` field (descriptive ids for search, template-semantics.md › Styles) is a
  different thing and never changes when a style is applied.
- Content elements already carry `role` (template-semantics.md › Roles). Their style role
  is derived by a fixed map in `packages/stylepick`, for example title, subtitle, eyebrow,
  heading → heading text; body, list, caption, blank → body text; quote → quote; stat → number;
  label, stat-label, date, price → label; cta → button; picture, logo → frame; icon → icon;
  chart, table → chart. No second content annotation is added.
- Decoration elements (no `role`) get `deco`, one of: ground, accent, card, divider,
  border, ornament-line, connector, ornament, texture, drawing (part of an illustration, never restyled). An element with `deco` is still
  decoration for keeping content (applying another template replaces it).
- `custom`: the properties the user set by hand. Only user edits add it; templates never
  carry it (the validator rejects it).

Elements with neither `role` nor `deco` are never changed by a style.

### 5.2 Custom properties

Setting a property in a panel adds it to `custom`; applying a style skips it and changes
the element's other properties. "Reset to style" clears `custom` for the selection.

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
   (`packages/pptx-artboard/src/theme.ts`). The existing Themes (editors.md › Themes) and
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

"Change layout" picks from templates whose layout option fits, and reuses keeping content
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
only; artboard never imports stylepick. `apps/web` passes a lazily loaded `stylepick`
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
strokeKind?: 'hand-drawn' | 'yarn' | 'stitch' | 'chalk' | 'woodcut' | 'brush' | 'crayon'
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
    lazy chunk per weight, never in the initial JavaScript; its MIT notice goes to NOTICE.
    A Lucide ↔ Phosphor name map lives in stylepick; an icon without a match keeps its
    current icon.
  - `ChartData` gains `lineWidth?` (px; line, scatter and radar series), `barRadius?`
    (fraction of bar width; dropped in PPTX), `gridColor?` (only with `gridlines`),
    `fontSize?` (px at the chart's own size, before any scaling) and `marker?: 'none' |
'circle' | 'square' | 'diamond'` (line, scatter, radar). PPTX: `lineWidth` → `a:ln w`,
    `marker` → `c:marker`, `gridColor` → the major gridlines' `spPr`, `fontSize` → `txPr`.
  - Layout features per template, computed by build-index and written as one lazily
    loaded JSON per category next to the catalogue (outside the index budget):
    `{ density, textDensity, align: 'left' | 'center' | 'mixed', whitespace, grid,
pictureShare }`, the area-weighted mean over the template's pages (websites over each
    page's full height, decks over all slides). `density` is elements per 1,000 × 1,000 px
    of page area and `textDensity` text characters per the same area; `whitespace`, `grid`
    (regularity) and `pictureShare` are 0–1. Exact formulas in template-semantics.md.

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

`applyStyle` never mutates its input, skips properties in `custom`, writes `doc.style`
and, for decks, `doc.theme`; `refit` lists text elements whose font or size changed and
`reicon` icon elements whose library or weight changed. The editor runs `keep/fit.ts` on
`refit`, regenerates the markup of `reicon` after loading the icon set, and commits
everything as one undo step. stylepick carries no icon SVG data.
`inferDeco` (with `ornamentKind`) lives on the templates side (`packages/templates/tools`)
and in artboard for imports.

## 6. Picture library

No new pictures are produced for the library (Tom, 2026-10-20), apart from the person
pictures below, decided earlier for the style cards (byeskills B43). It is built from the
pictures that exist: a chosen style uses its matching pictures where they exist; the
better a picture matches, the earlier it is used; when the matching ones run out, others
follow.

- **Sources**: every template picture, current and future: all `asset:` pictures in
  `packages/templates/assets` (currently about 11,500) and every picture that arrives with
  a Dot delivery or any new template; plus the 2,170 stimuli (a still life and a landscape
  for every style) and the person pictures.
- **Person pictures** (byeskills B43, Tom 2026-10-19; restored 2026-10-21): a third
  stimulus picture for the 380 styles that draw people (the former families photography,
  painting, drawing, printmaking, art movements, animation and comics, genre, and the East
  Asian painting and print styles; not folk crafts, professions, literature, design or
  architecture). One fixed scene, only the rendering changes: an adult reading a book in a
  chair by a window. Made by Dot and reviewed one by one, like the stimuli; never committed.
  They show on the style cards (section 7) and join the library with the subject "person".
- **Subjects**: a two-level list of about 60 subjects (nature › mountains and water, food ›
  desserts, city › street, business › desk, festival › Lunar New Year, abstract ›
  geometric…).
- **A picture record** holds subject, style, main colours, aspect, where text can sit,
  licence (CC0-1.0), generator and prompt. Subjects come from the generation prompts in
  `packages/templates/assets/manifest.json` (5,195 of 7,832 prompts already contain a
  "Subject:" sentence, and new prompts must, AUTHORING.md › Restylable templates), from the
  "picture subjects" lists Dot delivers for pictures without one, and from model labelling
  for the rest, checked by script; styles from the template's `styles` and the stimuli
  plan; colours, aspect and text side are measured from the pictures.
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
- **After creation** pictures never change with style or template. "Replace picture" lists
  candidates ranked for the current style and the slot's subject; with an image-capable AI
  configured by the user it also offers "Generate in this style", an extra, not the main
  path.
- **Hosting**: the existing asset packs, on the template and picture hosting already
  planned (TODO.md, the template and picture site split); the library adds records, not
  pictures. Pictures never enter git.

## 7. Picker and restyling

**Creating a document.** The template gallery gets a style bar ("As designed" by default).
A style card shows the style's still life, landscape and, where it exists, its person
picture. Choosing a style opens the picker; after a choice, the visible template cards are rendered
live in that style, reordered by layout fit, with picture slots filled as in section 6.
Choosing a template creates the document with the style applied. "Blank with this style"
creates an empty document carrying the style.

**While editing.** A Style panel shows the current style and the eleven items. "Change
style" opens the picker with every card previewing the user's own current page in that
style (hover enlarges; choosing applies to the whole document in one undo step). "Fine-tune"
lists the options of each item, best fit first, previewed on the current page. "Change
layout" as in 5.5.

**The picker** (shared by both): 12–24 recommendations from document kind, use and the
current style's temperament; search over names and keywords in the user's language; "More
like this" on every card; browsing by the category tree with facet filters (era, region,
use, complexity, temperament sliders); "Not sure?" — a few rounds of choosing between
pictures, built from the byeskills session engine; favourites and recently used; "Save as
my style".

**Speed.** Only visible cards render, styled in a worker and drawn small; large documents
preview the current page only. Stylepick data and the picker load on demand: they never
enter the initial bundle or the template catalogue index and shelf (their size budgets
stay as they are); restyling gallery cards adds nothing to the index.

## 8. AI

GladOffice calls only the user's own AI.

- Generating or rewriting a document, the AI receives a short brief of the current style
  from the byeskills fragments (six languages; other languages get English with an
  instruction to answer in the user's language): tone of copy, layout tendency, what to
  avoid.
- The AI writes content by role (`write_content`); styling is the engine's job.
- `restyle_design` is extended without breaking its signature: `{style?, items?, palette?, mode?, font?}`; `style` or `items` call `applyStyle`, the existing fields keep their meaning (agent-editors.md).
- `gladoffice guide style` prints the current style brief for external agents.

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
- The byeskills design core keeps its unit tests (session, palette, compile, specimen) when
  it moves; the ten profile snapshots stay byte-identical.

## 10. Languages and licences

- Style, category, facet, option and interface names in the 21 interface languages,
  translated by Codex `gpt-6.1-sol` at xhigh and reviewed; zh-TW generated.
- Style briefs (fragments) stay in six languages.
- Code, style data, option libraries and fragments: MIT; pictures: CC0-1.0, recorded per
  picture. `data/bans.json` and the base fragments adapted from pbakaus/impeccable
  (Apache-2.0) and leonxlnx/taste-skill (MIT) keep both notices in
  `packages/stylepick/NOTICE`; the limited-colour paper and ink values come from
  yanliudesign/mono-color-skill (MIT). New files carry the SPDX line.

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
(`tools/images/*`) move with step 6, when the picture library needs them; the coverage
report, palette check and simulation tools stay in byeskills. The small shared
byeskills modules the core uses (language list, PRNG, share codes, paths) become local
modules of the package; zh-Hant conversion is dropped (GladOffice generates zh-TW). Pictures are never committed. When the picker ships,
byeskills removes its design module and `/design` pages and links to GladOffice instead.
