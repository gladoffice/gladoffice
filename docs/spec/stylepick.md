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

| Topic            | Decision                                                                                                                                                                                                                                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mechanism        | **Role annotation, values rewritten** (not references resolved at render time). Elements keep literal values, so the renderer, every export and PPTX import stay as they are. Each element carries a style role; the document records its style; applying a style writes the style's values into every element by role. |
| Layers           | A **style** sets all eleven items at once; **fine-tuning** changes one item. A tuned set can be saved as the user's own style.                                                                                                                                                                                          |
| Items            | Colour, font pairing, lines and borders, shapes and frames, layout, motion, texture, ornaments, icon style, chart style, photo treatment.                                                                                                                                                                               |
| Pictures         | Pictures are chosen **only when a document is created**, ranked by how well subject and style match (section 6). Changing style or template later never changes a picture; the user replaces pictures by hand. Generating a picture with the user's own AI is an extra, not the main path.                              |
| Frames vs photos | Frame shape and border follow the style (they belong to shapes and frames). Colour filters on photos do not, unless the user turns on "Apply the style's colour to photos".                                                                                                                                             |
| Picker           | Recommendations first, search, "more like this", browse by category and facets, and a short "Not sure?" guide. While editing, every style card previews the user's own current page.                                                                                                                                    |
| Taxonomy         | One category tree (two levels, each style in exactly one place) plus facets: era, region, temperament, suitable uses, complexity.                                                                                                                                                                                       |
| Package          | `packages/stylepick` (`@gladoffice/stylepick`): data and pure functions, no editor code. The editor parts live in `packages/artboard`.                                                                                                                                                                                  |

## 2. Order of work

Each step gets its own section in this file (or its own spec) and its own plan before code.

1. **Catalogue and taxonomy** (section 3): import the byeskills data with history; category
   tree, facets and suitable uses for all 1,085 styles; the template style vocabulary
   (`packages/templates/styles/`) is generated from the catalogue.
2. **Item libraries** (section 4): the options of the eleven items and each style's
   defaults.
3. **Style roles and the apply engine** (section 5.1–5.5): annotations, custom flags, the
   pure apply function, new line renderers, export fallbacks.
4. **Template annotation** (section 5.6): style roles on all 5,754 templates.
5. **Picker and restyling UI** (section 7).
6. **Picture library** (section 6): runs in parallel from step 1 on, because producing
   pictures takes longest. Until it lands, templates keep their own pictures, ranked by
   match.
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
`bun run stylepick:vocabulary` from `packages/stylepick/data/`: the catalogue, the 51
GladOffice-only ids (`gladoffice-styles.json`), the 25 per-language label lists
(`names/<lang>.json`, moved verbatim, plus the 28 styles added on 2026-10-19), the 261
aliases (moved verbatim) and one label override (the current Chinese label of `ukiyo-e`). New styles
get English names that collide with no existing style name or category id
(case-insensitively), since search matches on them.

## 4. Item libraries

Every option has an id, names in the 21 interface languages, the temperament and tags it
suits, and its PPTX fallback.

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
| Photo treatment   | Filter, tint, mask and border for photos                                                                                                                                    | about 30                                                                  |

## 5. Documents

### 5.1 Records

- `ArtboardDocument.style`: the style id, the option id of each item (tuned values
  included) and the data version, so older documents keep their values after the catalogue
  changes.
- Each element: `styleRole` and `custom` (the list of properties the user set by hand).

Style roles (about twenty): text roles (title, subtitle, body, emphasis, quote, number,
label, button text), fills (ground block, accent block, card), lines (divider, border,
ornament line, connector), and frame, ornament, icon, chart, texture. Elements without a
style role are never changed by a style.

### 5.2 Custom properties

Setting a property in a panel adds it to `custom`; applying a style skips it and changes
the element's other properties. "Reset to style" clears `custom` for the selection.

### 5.3 Applying a style

`applyStyle(doc, style, options) → doc` in `packages/stylepick`, pure and deterministic,
one undo step in the editor:

1. Write colour, font, line, shape, icon and chart values by style role.
2. Ornaments: replace each ornament with the piece of the same kind from the new style's
   set, in the same box; hide it when the set has no such kind.
3. Texture: set the page ground texture.
4. Motion: replace entrance, emphasis and transition effects with the new set; animations
   the user set by hand are custom and stay.
5. Text that no longer fits after a font change shrinks with the existing fit logic
   (`packages/artboard/src/keep/fit.ts`).
6. Pictures keep their source. Frames take the new mask and border; photo filters change
   only with the option above.

### 5.4 New line kinds

Drawn lines (hand-drawn, yarn, stitch, chalk, woodcut, brush, crayon) are generated from
their parameters with a fixed seed per element, so the same document renders the same
every time. SVG, PDF, HTML and images draw them as they are; PPTX gets a freeform shape or
a picture.

### 5.5 Changing layout

"Change layout" picks from templates whose layout option fits, and reuses keeping content
(`packages/artboard/src/keep/`), which must also carry over the user's own animations and
photo filters and crop (it drops them today).

### 5.6 Templates, imports and old documents

All 5,754 templates get style roles: a script infers them from element type, size,
position and content role; a model reviews the uncertain ones; the validator requires them.
PPTX imports and older documents get roles from the same inference when opened; an element
the inference is unsure about gets no role and is left alone.

## 6. Picture library

- **Subjects**: a two-level list of about 60 subjects (nature › mountains and water, food ›
  desserts, city › street, business › desk, festival › Lunar New Year, abstract ›
  geometric…). No faces: people only as silhouettes, from behind or as hands, as with the
  stimuli.
- **Template slots**: each picture slot of a template gets a subject, from the asset
  descriptions in `packages/templates/assets/manifest.json` and the element role, assigned
  by a model and checked by script.
- **A picture records** subject, style, main colours, aspect, where text can sit, licence
  (CC0-1.0), generator and prompt.
- **Sources**, in this order: pictures made for the library (Dot, reviewed one by one, as
  the stimuli were); the existing template pictures (about 11,500, once given subjects);
  the 2,170 stimuli (still life and landscape).
- **Filling at creation**, for each slot, candidates are ranked: same subject and style;
  same subject, similar style (by `similar`); similar subject, same style; same style, any
  subject; anything. Aspect and text side lower the rank when they do not fit; no picture
  is used twice in a document.
- **After creation** pictures never change with style or template. "Replace picture" lists
  candidates ranked for the current style and the slot's subject; with an image-capable AI
  configured by the user it also offers "Generate in this style".
- **Production**: first the top 300 styles × top 30 subjects (about 9,000 pictures) in
  batches through Dot; popularity from the styles' uses, template usage and Tom's choice;
  the rest follows in batches. Pictures are hosted on our own domain as an asset pack and
  never enter git.

## 7. Picker and restyling

**Creating a document.** The template gallery gets a style bar ("As designed" by default).
Choosing a style opens the picker; after a choice, the visible template cards are rendered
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
preview the current page only.

## 8. AI

GladOffice calls only the user's own AI.

- Generating or rewriting a document, the AI receives a short brief of the current style
  from the byeskills fragments (six languages; other languages get English with an
  instruction to answer in the user's language): tone of copy, layout tendency, what to
  avoid.
- The AI writes content by role (`write_content`); styling is the engine's job.
- `restyle_design` takes a style id or item options and calls `applyStyle`.
- `gladoffice guide style` prints the current style brief for external agents.

## 9. Tests

- **Data**: every style has a category, all facets and defaults for all eleven items; every
  option is used by at least one style; names complete in every language; `similar` is
  stable; the generated vocabulary is byte-identical to the committed files for every
  existing id (a test regenerates and diffs) and adds exactly the new styles; every alias
  points to a vocabulary id; keywords align with English (same count in `tr`, at most five
  `extra`, no duplicates).
- **Engine**: same document and style give byte-identical output; ten successive style
  changes and back equal a direct application; custom properties stay; one undo restores
  the document.
- **Templates**: all 5,754 pass the role validator; each renders in 20 reference styles
  without errors or text overflow; comparison images for spot checks.
- **Exports**: each new line kind in PPTX, PDF, SVG and HTML.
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

| byeskills                                                                                                     | GladOffice                                                              |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `src/design/core/*.ts` (session engine, palette and colour maths, compiler, profile and share code, specimen) | `packages/stylepick/src/core/`                                          |
| `data/design/*.json`, `data/design/keywords/`                                                                 | `packages/stylepick/data/`                                              |
| `data/design/fragments/<lang>/<dimension>/<id>.md`                                                            | `packages/stylepick/ai/prompts/<lang>/<dimension>/<id>.md`              |
| `stimuli/plan.json`, `stimuli/manifest.json`                                                                  | `packages/stylepick/stimuli/`                                           |
| `tools/images/*`, `tools/catalogue-*.ts`, `tools/design-simulate.ts`, design parts of `tools/lib/`            | `packages/stylepick/tools/`                                             |
| design unit tests and profile snapshots                                                                       | `packages/stylepick/src/**/*.test.ts`, snapshots under an `/i18n/` path |

The quiz, catalogue and palette pages (`src/design/app/`) do not move. The small shared
byeskills modules the core uses (language list, PRNG, share codes, string tables) become
local modules of the package. Pictures are never committed. When the picker ships,
byeskills removes its design module and `/design` pages and links to GladOffice instead.
