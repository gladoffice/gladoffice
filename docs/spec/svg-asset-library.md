<!-- SPDX-License-Identifier: Apache-2.0 -->

# SVG asset library: rigged, recolourable SVG assets

Owner decision, 2026-11-16: a library of about 1,200 SVG assets (people and characters,
animals, objects, vehicles, buildings and scenes, nature, decorations and symbols) in four
styles, drawn by the owner's outside agent (Dot) to this file's format and checked by
`tools/svg-assets/check.mjs`. Characters stand on one of two **standard rigs** (humanoid,
quadruped), so the shared motions (idle, walk, run, wave, sit, jump, talk…) work on every
one of them. Every asset carries **named swatches**, so one swatch recolours every use.

The library succeeds the SVG assets of [svg-editor.md](svg-editor.md) (SVG assets,
Samples); the bones are those of [svg-bones.md](svg-bones.md). This file is the contract
between the drawers, the checker and the editors.

## 1. The asset file

One asset is one hand-authorable SVG file, `<id>.svg`. It is valid, self-contained SVG
that every browser draws as it is (no editor needed), plus a small JSON block of metadata.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">{ …JSON… }</gladoffice:asset></metadata>
  <defs> …linear gradients, shaded-game style only… </defs>
  <g data-gladoffice-bone="thigh-l"> …the far leg's thigh shapes… </g>
  <g data-gladoffice-bone="chest"> …torso shapes… </g>
  <g data-gladoffice-bone="thigh-r"> …the near leg's thigh shapes… </g>
  …
</svg>
```

- **Pixel assets** (`style: "pixel"`) follow section 15 where it differs (a viewBox in art
  pixels, frames, palettes, tiles).
- **Root:** `xmlns="http://www.w3.org/2000/svg"`, `viewBox="0 0 W H"` with `width="W"`
  and `height="H"`; W and H whole numbers, the longer side exactly 1000, the shorter 250–1000.
  No other root attribute.
- **Metadata first:** the root's first child is one `<metadata>` holding one
  `<gladoffice:asset>` element (namespace `https://gladoffice.com/ns/svg-asset/1`) whose
  text is the JSON of section 2. Nothing else is in `<metadata>`.
- **Draw order is document order.** Back parts first.
- **Coordinates are absolute.** No `transform` attribute anywhere; numbers have at most
  one decimal.
- **Parts are bone groups.** A part is a `<g data-gladoffice-bone="<bone id>">`; every
  shape in it moves rigidly with that bone (svg-bones.md, rigid binding). Several groups
  may name the same bone (a sleeve behind the torso and a cuff in front). A bone group
  never contains another bone group: the bone tree lives in the metadata, the draw order
  in the markup, so a far arm can be behind the torso and a near arm in front while both
  hang from the chest (svg-bones.md: bones are a tree, draw order is not).
- This is the existing `data-gladoffice-bone` wrapper of svg-bones.md (Save and export)
  in its setup-pose form: the editor's own saved file nests one wrapper per bone of the
  chain with transforms that compose to the identity in the setup pose; an asset writes
  only the innermost wrapper, without transforms. Opening an asset as a plain SVG drops
  the wrappers and keeps every shape where it is drawn (svg-import, `isBoneWrapper`), so
  an asset already opens correctly in a plain import; section 11 adds the rig.
- **Allowed elements:** `svg`, `metadata`, `gladoffice:asset`, `defs`,
  `linearGradient`, `stop`, `g`, `path`, `circle`, `ellipse`, `rect`, `line`,
  `polygon`, `polyline`. Nothing else: no `text`, `tspan`, `image`, `use`, `symbol`,
  `clipPath`, `mask`, `filter`, `pattern`, `radialGradient`, `style`, `script`,
  `foreignObject`, `a`, `font`, comments with tooling notes.
- **Allowed attributes:** `id`; geometry (`d`, `cx`, `cy`, `r`, `rx`, `ry`, `x`, `y`,
  `width`, `height`, `x1`, `y1`, `x2`, `y2`, `points`); paint (`fill`, `stroke`,
  `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-miterlimit`,
  `stroke-dasharray`, `opacity`, `fill-opacity`, `stroke-opacity`, `fill-rule`); on
  `<stop>`: `offset`, `stop-color`, `stop-opacity`; on `<linearGradient>`: `id`, `x1`,
  `y1`, `x2`, `y2`, `gradientUnits="userSpaceOnUse"` (required; no `gradientTransform`,
  no `href` chains); `data-gladoffice-bone`, `data-gladoffice-swatch`, and the shape-only
  `data-gladoffice-stroke-object` (section 4). No `style`,
  `class`, `on*`, `href`, `xlink:*`.
- **Colours:** `#rrggbb` only (lower or upper case), `none`, or `url(#id)` of a gradient
  in the same file. No `currentColor`, no CSS variables, no named colours.
- **Every colour is a swatch** (section 3): every element with a colour in `fill`,
  `stroke` or `stop-color` has `data-gladoffice-swatch`, and the colour is that swatch's
  value. An element with both a coloured fill and a coloured stroke names the fill's swatch
  and its stroke must be the `outline` swatch (or the same swatch). An element filled with
  a gradient (its stops name their own swatches) names its stroke's swatch, or may stroke
  in an `outline` tone under any swatch name (P1 review, 2026-11-16).
- **Ids** are unique, lower-case kebab-case; only gradients need one.
- **Ids are file-local** (library review, 2026-11-19): two assets may use the same id
  (`g-1`, `neck`), so no host puts two assets' markup into one document as it is. A host
  reads the gradients into its own model, under its own ids (the SVG Vector editor's open
  and insert, section 11; the native insert, section 13), or shows the file on its own (an
  `<img>` or `<image>`: thumbnails, pictures, Docs). A tool that draws several assets on one
  page (a review sheet) prefixes each asset's ids first (the SVG Vector editor's
  `scopeMarkupIds`, `apps/svg/src/io/render-ids.ts`, does it for markup).
- **No text, no external references, no fonts.** Words, numbers and logos are drawn as
  shapes, never as letters a user would expect to edit; no real brand, logo, flag of a
  real organisation or person's likeness.
- **Size:** at most 40 KB (40,960 bytes) per file; shaded-game style at most 80 KB;
  category `buildings` (scenes) at most 1.5 times that. Aim for half.
- **Licence:** original work for GladOffice, dedicated to the public domain under CC0 1.0
  Universal (`CC0-1.0`, owner, 2026-11-17), like GladOffice's other pictures (the code that
  reads, checks and places the assets is Apache-2.0); nothing traced or copied, no third-party
  asset, font or code. The library declares it in its `index.json` (`license`) and in its
  translation files (`license: "SPDX-License-Identifier: CC0-1.0"`, and the same SPDX line
  opens `pending.json`'s `$comment`); `ASSET-MODIFICATIONS.md` records who drew it.

## 2. Metadata

```json
{
  "format": "glad-svg-asset",
  "schema": 1,
  "id": "people-office-worker-flat-cut",
  "name": "Office worker",
  "tags": ["person", "office", "worker", "adult", "walk"],
  "category": "people",
  "style": "flat-cut",
  "view": "side",
  "rig": "humanoid-v1",
  "ground": 940,
  "size": { "class": "person-adult", "height": 1720 },
  "swatches": [
    { "id": "skin", "color": "#E9A77F", "tones": { "shade": "#BE795E" } },
    { "id": "hair", "color": "#183E37" },
    { "id": "primary", "color": "#2F6B57", "tones": { "shade": "#183E37" } },
    { "id": "secondary", "color": "#ADB7D6", "tones": { "shade": "#72849A" } },
    { "id": "accent", "color": "#E47869" }
  ],
  "bones": {
    "root": { "pivot": [500, 940] },
    "hips": { "pivot": [500, 560] },
    "head": { "pivot": [505, 275], "tip": [505, 165] }
  },
  "poses": { "walk-contact": {}, "walk-passing": { "shin-l": 50 } },
  "author": "GPT-6 Astra xhigh"
}
```

- `format`: `"glad-svg-asset"`. `schema`: `1`. The optional `minor` is 0 when absent.
  Templates and documents saved from them hold assets with the older `"format": 1` without a
  `schema`: opening one (section 11) still reads it, the checker and the import refuse it.
- `id`: `<category>-<subject>-<style>`, lower-case letters, digits and single `-`, at most
  64 characters, unique in the library, never changed; the file is `<id>.svg`.
- `name`: English, sentence case, at most 40 characters. `tags`: 3–8 English search words,
  lower case, each at most 24 characters, no repeats (what a user types to find it).
  Names and tags are translated later by Codex `gpt-6.1-sol` at xhigh (Sonnet only if Codex
  refuses; owner decision, 2026-11-17), never by the drawer.
- `category`: `people`, `animals`, `objects`, `vehicles`, `buildings`, `nature`,
  `symbols` (section 5), and `tiles` for pixel assets only. `style`: `flat-cut`,
  `mono-line`, `rounded-cartoon`, `shaded-game`, `isometric`, `hand-drawn` (section 4), one of the four set styles
  `humaaans`, `open-peeps`, `kenney-toon`, `kenney-shape` (section 4, Set styles), or
  `pixel` (section 15).
- `view`: `side` (side elevation; a character faces right, toward +x), `front` (faces
  the viewer), `three-quarter`, `top` (plan view, symbols and maps), `icon` (no
  perspective: symbols and badges). The SVG Vector editor reads the older spelling
  `top-down` in a saved file as `top`. A left-facing variant is never drawn: hosts mirror.
- `rig`: `humanoid-v1`, `quadruped-v1` (section 6), `parts` (the asset's own bones:
  doors, wheels, leaves, wings) or `none` (a still with no moving parts).
- `ground`: the y of the ground line for a subject that stands (the lowest painted point
  lies on it), else `null`. Characters on a standard rig: `ground` is `H − 60`.
- `size`: `class` from the scale chart (section 5) and `height`, the real height in mm of
  what is drawn (for a person, standing height), or `null` for symbols and icon views.
  Hosts use it to place assets in scale.
- `swatches`: section 3.
- `bones`: every bone the file uses. For a standard rig, the rig's bones by id with
  `pivot` (absolute viewBox coordinates) and, for bones the rig marks `tip`, the `tip`;
  `parent` comes from the rig and is not written. Extra bones (hair, scarf, tail of a
  coat, a held prop, wings) have ids that start with `x-` and give `parent` (any bone),
  `pivot` and `tip`. For `parts`, every bone gives `parent` (a bone id or `null`),
  `pivot`, optionally `tip`, and optionally `hint`: what the part does, in a few words
  (`"rotate -30..30"`, `"spin"`, `"scaleX 1..0.2 (door opens)"`, `"fade in"`). For
  `none`, `{}`. A **part position** is the drawing with parts moved along their hints (a
  hint's end, or a value between); the bone tree carries each part's children with it,
  except a vehicle's wheels, which stay planted (section 6, Construction).
- `poses`: the key poses the asset ships with, by id (section 6), each `{}` (the rig's
  standard values) or the bones whose angle this character needs different (degrees,
  section 6). A side-view humanoid ships `walk-contact` and `walk-passing` and may add
  one more; a side-view quadruped ships `trot-reach` and `trot-passing`. Front views ship
  `wave` (humanoid). Others ship none (`{}`).
- `author`: the model and effort that drew it. A drawing by two models names both
  (`Claude Fable 5.2 high + Claude Opus 5.5 high`). A Claude model is named in full,
  `Claude <Family> <version> <effort>` (docs/spec/author-names.md): the import refuses
  `Opus 5.5` or `Claude` alone (acceptance: `the import refuses a Claude author without its
effort`); any other non-empty text is kept, so no list of authors needs extending when a new
  model draws. History (owner decisions, 2026-11-25 and 2026-11-30): Duet's first delivery,
  FS1, arrived as `Claude`; its Fable drawings (effort high) are `Claude Fable 5.2 high`, the
  17 Fable started and another Claude model finished are `Claude Fable 5.2 high + Claude
Opus 5.5 high`, and the bard Opus drew from scratch is `Claude Opus 5.5 high`. FS3-B01's
  five, FS1R's 45, FS2's 87 and FS4's 53 (drawn by Opus subagents at effort medium) are
  `Claude Opus 5.5 medium`, and the 253 drawings of our own Fable runs (all at effort
  medium) are `Claude Fable 5.2 medium`.
- `start` (optional; owner, 2026-11-18, Dot's R1 report): `"empty"` declares that the
  asset's animation starts from nothing, on purpose: a draw-on, reveal or unrolling asset
  (a check mark drawn on, a cross, an arrow drawn along its arc). Only for `rig: "parts"`,
  and only when every painted shape is in a bone that opens from nothing: its own hint or
  an ancestor's says `draw-on` (or `draw on`) or `fade in`, or `scale`, `scaleX`,
  `scaleY`, `opacity` or `fade` with a range that has 0 at one end (`scale 0..1`,
  `opacity 1..0`). A fill that grows (`fill 0..1`) does not open its part from nothing:
  the outline stays. The file itself is the setup and still shows the whole drawing (the
  library's thumbnail, the insert), so it passes every rule as any other asset; only its
  part positions may be blank or nearly blank (section 9, `--part-position`). Without the
  field, a blank part position is a defect, as before.
- `motions` (optional; decision 2026-12-31): the ready motions of a `parts` asset, by id
  (section 10, Own motions). An asset on a standard rig has its rig's motions and never this
  field.
- No other field. Later formats add fields (section 8) and raise `format` only when an
  old reader would draw an asset wrongly.

## 3. Swatches

Each asset has **4–6 named swatches** (mono-line, which has one line colour and at most
two fills, has 2–4; hand-drawn, an ink and a few washes, has 2–6). A swatch has an `id`, a base `color` and at most
three `tones` (named variants of the same material: `shade`, `deep`, `light`, `rim`).
An element names its colour as `data-gladoffice-swatch="<id>"` (the base) or
`"<id>.<tone>"`; the colour written in the attribute is exactly that value, so the file
draws correctly anywhere without any tooling.

- Swatch ids: the roles `skin`, `hair`, `primary`, `secondary`, `accent`, `outline`,
  `metal`, `glass`, `wood`, `foliage`, `ground`, `light` (the bright paper or highlight
  colour), or another lower-case kebab id when none fits. One material, one swatch: skin
  and its shadow are one swatch with a `shade` tone, never two swatches.
- `outline` is the swatch of every outline stroke (mono-line and rounded-cartoon) and of
  dark linework.
- **Recolouring** (editors, sections 7 and 11): setting a swatch's base colour rewrites every
  element that names it; each tone keeps its offset from the base in HSL (hue turned by
  the same angle, saturation and lightness moved by the same amount, clamped), so a
  shadow stays a shadow of the new colour. A tone can then be set by hand. One recolour is
  one undo step.
- A ground shadow under a subject uses the `outline` swatch (or `ground`) with
  `opacity`, never pure black.
- **An id says what it holds** (owner decision, 2026-11-25, FS1 review). A swatch is named for
  the material it colours: a figure with no metal has no `metal` swatch (the bard's buckle,
  buttons and brooch are horn: `horn`), and a figure whose tunic and breeches are dyed leather
  has no `cloth` swatch for them (the blacksmith's and the dwarf's: `jerkin`). A delivery that
  reuses an id for another material is renamed on import, id by id, in the metadata and on
  every element and gradient stop that names it; the colours and every binding stay, so
  recolouring by swatch (above) works as before. A template that recoloured the old id would
  need the new one; none did for these three.
  **Drawing rule 15: at most three of the four materials** (owner decision, 2026-11-26). The
  drawing package's rule 15 asked skin, cloth, leather and metal to differ by at least 30 L*,
  and its body-fill range is L* 8–95. Four materials 30 apart need 90 L*; the range gives 87
  (about 86 once each base keeps its shade and light tones inside it), so the closest pair
  could be 28 or 29 at best, and every shaded-game delivery that kept all four swatch ids
  made one material look like another (cloth as leather, metal as horn) to meet it. The rule
  is now: **a shaded-game figure has at most three of the swatches `skin`, `cloth`, `leather`
  and `metal`**, and the base colours of those present differ pairwise by at least 30 L*
  (the 30 L* minimum is kept). The checker measures both: a figure with all four swatch ids
  fails (`materials`, error), and a pair of the present materials whose base colours are
  under 30 CIE L* apart warns (`material-spread`, warning, like `value-spread`). Not for
  other styles. No library figure is exempt (2026-11-27): of the six that had been known
  exceptions, the bard, blacksmith and dwarf warrior already held `horn` or `jerkin` from
  the FS1 import, and the other three had one swatch renamed for what it holds, colours and
  bindings kept (pack `assets-20261127rule15`): the duelist's lavender doublet and breeches
  `cloth` → `silk`, the elder king's crown, trim and buckle `metal` → `gold` (as the dwarf
  warrior's `bronze`), the frost giant's blue sash `cloth` → `wool`. The duelist's and the
  elder king's `material-spread` warnings stay: her skin tone and his purple robe are the
  drawings' identity, and the third material cannot sit 30 L* from both in the body-fill range.

## 4. Styles

Six styles (the first four, and `isometric` and `hand-drawn`, added by the owner on
2026-12-03), the four set styles below and the pixel style of section 15; one asset is in exactly one. Every style follows the drawing craft of
packages/templates/AUTHORING.md (recipe 28): real proportions, one view per drawing,
verticals vertical, the two or three features that make a subject recognisable drawn so
they read at 240 px, clean arcs and smooth Béziers, every line landing on another line or
an edge. Stroke widths are in viewBox units (longer side 1000). Where a stroke is the
object itself (a neon tube or bicycle frame), its physical thickness is exempt from the
line weights below. Name the object on that individual unfilled shape with
`data-gladoffice-stroke-object="bicycle-frame"` (a lower-case kebab id) for visual review.

- **`flat-cut` — flat cut-paper.** Solid filled shapes with crisp edges, no outlines
  around filled shapes (a stroke only where a thin line is the object: a bicycle tube, a
  stem, a cord, a spoke), no gradients, at most one flat darker tone for a fold or an
  underside. At most three line weights, capped at 14, 8 and 4 for tubes, inner lines and details.
  New drawings take the thin end of each band (owner, 2026-12-04: thinner lines): about 10 for a
  tube or a silhouette line, 6 for a line that outlines or separates a form, 3 or less for a fine
  mark; the caps stay, so existing assets stay valid.
  Adult proportions. Reference: the five Astra pilot assets (the package's
  `reference/astra/`) and the Larkspur look. Do: big quiet shapes, two or three tones
  per material. Don't: outlines, textures, more than one shading tone, tiny details
  that vanish at 240 px.
- **`mono-line` — mono-line.** Use one stroke weight of 20 for the whole drawing (owner,
  2026-12-04: thinner lines; 24, or 20 for a busy scene, before), with a hard maximum of 28
  (owner decision, 2026-12-01): 24 is no longer offered for new assets, and existing assets at 24
  stay valid. Use round caps and
  joins and the `outline` swatch for all lines; fill
  little or none: at most two flat fill swatches as colour patches behind the lines.
  **Paper under-fill on limbs** (owner, 2026-11-17, from the mono-line masters): each limb
  segment of a rigged character may have a stroke-less fill in the paper (background)
  swatch (`light` or `paper`) under its two open side lines, inset by half the line
  width with round ends on the pivots, plus the hidden outline-coloured disc under each
  joint; it hides the segment behind it when a joint bends and does not count toward the
  two fill swatches. Other areas keep little or no fill.
  Do: continuous confident lines, open ends, the same weight for big and small things.
  Don't: two weights, hatching, a fill under every shape, gradients. **Junctions**
  (owner, 2026-11-17): where a line runs behind another it ends at a T-junction (on the front
  line or one line width short); no paper halo under lines. **Limb roots**
  (Astra A/B, 2026-11-17): arms and legs start under the jacket's or the hem's outline
  (the sleeve and trouser lines continue the body's contour); a limb root is never drawn
  as a circle (it reads as a shoulder pad and closes a loop between the thighs).
- **`rounded-cartoon` — rounded cartoon.** A thick dark outline (`outline` swatch, 14
  for the silhouette and 8 inside for new drawings (owner, 2026-12-04: thinner lines; 14–18 and
  8–10 before, so existing assets stay valid), maximum 20) along the silhouette and every part edge (checker
  `cartoon-outline`: a part whose visible edge is less than half outlined, or a figure
  under 90 %, warns; a stroke hidden under a fill drawn later does not count; a cast shadow on the
  ground, in a `shadow` or `ground` swatch or a flat ellipse on the lowest edge, needs no
  line; nor does a fill edge on the viewBox border, where a full-bleed layer is cut off (P4
  layered scenes); a part filled in a dark outline colour (a tyre, an eye, a cord) is its own
  outline; a part whose bone is named for a soft edge (`light`, `glow`, `beam`, `steam`, `smoke`,
  `mist`, `fog`, `haze`, `shine`, `highlight`, `sparkle`, `liquid` seen through glass) is drawn soft
  and needs no line, so name such bones that way; owner, 2026-11-17), round shapes, bright saturated fills, one flat shade
  tone, big expressive heads and eyes; characters 3–4.5 heads tall. Do: squash-friendly
  round volumes, clear silhouettes, cheerful colour. Don't: thin lines, realistic
  anatomy, gradients, sharp corners.
- **`shaded-game` — shaded game style (trial).** The look of a Spine-rigged 2D game
  character in vector: base colours with `linearGradient` shading
  (`gradientUnits="userSpaceOnUse"`), highlight shapes (a lighter tone, `opacity`),
  core-shadow shapes (a darker tone) and a rim light on the edge away from the light
  (light from the upper left), and **no hard contour stroke** round the silhouette: the
  form reads through value and rim light (owner, 2026-11-17, after the Astra A/B: a hard
  uniform outline looked worse). Where 240 px needs help, a soft darker edge tone inside
  the silhouette (a filled band in the shade or deep tone along the shadow side), never a
  stroke (checker `shaded-outline`: four or more dark strokes, or dark underlays just
  larger than three or more parts, warn; a dark edge made by gradients alone is judged on the
  sheet). A clear value spread: a material's lightest and darkest tones differ by at least
  30 L* (`value-spread` warning), so the figure is not washed out, and a figure has at most
  three of the materials skin, cloth, leather and metal, 30 L* apart (section 3, `materials`
  and `material-spread`). Each gradient stop names a
  swatch tone. The package carries the style's golden asset to compare against. Characters heroic, 6–7 heads tall (owner, 2026-11-17); creatures with
  readable silhouettes. Do: one light direction for every part, shading drawn per part so
  it rotates with the part, rim light on the far side. Don't: blur, filters, glows,
  radial gradients, more than three tones per material, shading that crosses a joint.
  Trial in the pilot (5–10 assets, characters and creatures); the owner decides after the
  pilot whether it becomes a family of 100–200.
- **`isometric` — isometric (owner, 2026-12-03).** Objects, buildings and small scenes in a
  true isometric projection: the three axes are vertical and 30° above the horizontal on
  either side (the 2:1 pixel ratio, 26.57°, is allowed instead, but one drawing never mixes
  the two). No perspective: parallel edges stay parallel and verticals stay vertical, whatever
  their depth. Each face is one flat fill; a material shows at most three tones, one for the
  top, one for the left and one for the right face (light from the upper left: the top
  lightest, the left in between, the right darkest), written as the swatch's base and two of
  its tones. Curves are allowed where the object is round (an isometric circle is an ellipse
  whose width is √3 times its height). No outlines round filled shapes, no gradients, at most
  three stroke widths as flat-cut (14, 8, 4) for thin objects (a pole, a cable), no filters,
  blur or masks (section 1 forbids them in every style). `view: "three-quarter"`; `rig`
  `none` or `parts` (the standard rigs are side and front views, so isometric characters wait).
  Size limit 40 KB. Do: build every object from boxes on the three axes, keep the same light on
  every face. Don't: a vanishing point, a fourth tone, a face shaded with a gradient.
  Checker (`isometric`, errors): `iso-faces`, a swatch drawn in more than three colours (a
  shape's swatch is its own or the nearest group's);
  `iso-angle`, a drawing whose straight edges (path, polygon, polyline, rect and line edges at
  least 12 units long; curves are not measured) are more than 40 % off the axes, by length: an
  edge is on an axis when its direction is within 2° of 0°, 90° or ±30° (or ±26.57°); a gable
  or a ramp may be off the axes, a whole drawing may not. `iso-angle` is also an error when the
  drawing mixes the 30° and the 2:1 axes, that is, when the shorter of the two families is more
  than 10 % of the sloped edge length (draw in one family; the 10 % only forgives rounding).
  Warnings: `iso-angle` over 20 % off the axes, or no straight edge on the 30° axes at all.
  `view` and `rig` outside the rule above are `style` errors. These are the checker's values
  (`tools/svg-assets/lib/styles.mjs`), under which the owner approved the SVG-STYLEPILOT1
  drawings (2026-12-06).
- **`hand-drawn` — hand-drawn (owner, 2026-12-03).** The look of a felt pen or a brush on
  paper: irregular lines with a slight wobble, made as stroked paths with round caps and round
  joins or as filled paths (a brush stroke that swells and thins), loose flat colour patches
  that need not meet the lines, and optional hatching for shade. Every painted shape is a
  `<path>` (no `circle`, `rect`, `ellipse`, `line`, `polygon` or `polyline`: a geometric
  primitive reads as a machine line). A limited palette: 2–6 swatches and at most eight
  colours in the file. Strokes 3–16 units wide on the 1000-unit side, at most three widths;
  no gradients, no raster, no filters, no text. `rig` `none` or `parts` (as isometric). Size
  limit 80 KB (wobbly paths have more points). Do: lines that overshoot or stop short a
  little, one ink colour, a few patches of wash. Don't: perfect circles and straight rulers,
  outlines of even width around every fill, more colours than a pen case.
  Checker (`hand-drawn`, errors): `hand-path`, a painted shape that is not a path;
  `hand-stroke`, a stroke without round caps and joins, or a width under 3 or over 16 (a
  `data-gladoffice-stroke-object` stroke is no line weight: neither this range nor the
  three widths count it);
  `hand-palette`, more than eight colours; more than three stroke widths is a `style` error.
  Warning: `hand-wobble`, when fewer than 40 % of the drawn path segments are curves (the
  lines look ruled).

### Set styles (owner, 2026-11-21)

Four styles keep the look of an outside CC0 illustration set: the set's own drawings,
re-cut for the rigs by Dot (the RG1 pilot and the RG2 batches; owner decision after the
RG1 report). They are not our own styles, so the rules that measure our own style do not
apply to them: no proportion rows (head and leg shares, landmarks, `wrist-crotch`,
`arm-frame`), no hand size, `hand-hang` or `shoulder-width` (craft), no `far-tone` and no
`skin-consistency` (coordinator decision, 2026-11-21, under the owner's rule that the colours
match the source: the set's own colours are authoritative), and no `skin-blob` for the styles
that shade with gradients. Every rule of
the format, the rig, the joints and the size applies. The list is one table in the checker
(`tools/svg-assets/lib/styles.mjs`, `SET_STYLES`), with the set's name, author and home
page for the credits (section 14, Credits).

| Style          | Set (author)                                                   | Rule family                                                              | Gradients             | Size limit |
| -------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------- | ---------- |
| `humaaans`     | Humaaans (Pablo Stanley)                                       | flat-cut's: no outline round a filled shape, at most three stroke widths | no                    | 40 KB      |
| `open-peeps`   | Open Peeps (Pablo Stanley), coloured with its official palette | flat-cut's                                                               | no                    | 80 KB      |
| `kenney-toon`  | Toon Characters 1 (Kenney)                                     | none: the set's linear-gradient shading                                  | linear, one bone each | 80 KB      |
| `kenney-shape` | Shape Characters (Kenney)                                      | none: the set's linear-gradient shading                                  | linear, one bone each | 80 KB      |

Kenney Shape's mascots are `rig: none` (parts and assembly, no bones; owner, RG2). The Open
Peeps covid-19 figures (RG2-D03, D04) all go into the library, tagged `mask` or `medical`
(owner decision, 2026-11-22). Each
asset of a set style records its source (section 14, Provenance of the set styles).

**The AI and the people sets** (owner decision, 2026-11-21; the Chinese original is in
`docs/spec/owner-words.json`, "2026-11-21 people sets"). In English, as the AI is told (the `svg_asset_search` description, svg-editor.md, SVG
assets): "For people, use the four new sets first (humaaans, open-peeps, kenney-toon,
kenney-shape). Old people sets are a fallback: use one only when no new set has a fitting
character, profession or style AND the old one matches both. Users still see and can use the
old people in the library." No old people asset is deleted or hidden, and an old set may be deleted only when every character in it has a
one-to-one replacement. A search with words lists the assets of the set styles first, each
group in its own order (`searchSvgAssets`), and each hit names its `style`.

## 5. Categories and the scale chart

Categories (about 1,200 in all): `people` (people and characters, ~250), `animals`
(~100), `objects` (objects and props, ~380), `vehicles` (~80), `buildings` (buildings and
scenes, ~150), `nature` (~120), `symbols` (decorations and symbols, ~120).

**Scale.** A humanoid on the standard rig is drawn at **2 mm per viewBox unit** in a
1000 × 1000 box with the ground at 940, so every person in the library has the same scale
(an adult of 1,720 mm stands 860 units tall). **Stylised scale for fantasy characters** (owner, 2026-11-17): a humanoid
of the class `character-large` (a giant, a mech: taller than the 1,880 mm the box holds at
2 mm per unit) or `character-small` (a goblin, a gnome, a sprite: at 2 mm per unit at most
650 units, small in its frame) is drawn to fill the box instead — at least 800 units tall
(large) or 600 (small), feet on 940 — and states its real height in `size`; hosts place it
in scale from that. Its proportions may be stylised (big head, long arms) within the
style's head range plus the child allowance. **Padding** (one rule, the checker's
`padding` error; P1 review, 2026-11-16): an asset without a standard rig is framed tightly,
its drawing spanning at least 80 % of the box on at least one axis (the box is fitted to
the subject; the other axis may keep room, a pin's shadow or a car's road line); assets on a
standard rig keep room for their poses and the humanoid scale, so the rule does not apply
to them. Every asset says its real height in `size`. Proportions
between things drawn in one asset (a person and a bike, a door in a house) follow the
chart.

The chart is `tools/svg-assets/scale-chart.json` (`class`: real height range in mm). The
checker refuses a `size.height` outside its class's range and an unknown class. A
subject with no fitting class takes the nearest one; new classes are added to the chart,
never invented in an asset. The classes:

| Class           | Height (mm) | Class            | Height (mm)       |
| --------------- | ----------- | ---------------- | ----------------- |
| person-adult    | 1,550–1,950 | scooter          | 1,000–1,300       |
| person-child    | 900–1,450   | motorbike        | 1,050–1,400       |
| person-toddler  | 700–950     | car              | 1,350–1,700       |
| character-small | 600–1,300   | van              | 1,800–2,500       |
| character-large | 2,000–4,000 | truck            | 2,800–4,200       |
| dog-small       | 250–450     | bus              | 2,800–3,300       |
| dog-medium      | 450–850     | tram             | 3,200–3,800       |
| dog-large       | 800–1,100   | train            | 3,500–4,500       |
| cat             | 230–450     | boat             | 800–6,000         |
| horse           | 1,600–2,500 | ship             | 8,000–40,000      |
| cow             | 1,300–1,900 | plane-small      | 2,000–4,000       |
| rabbit          | 150–400     | airliner         | 10,000–20,000     |
| fox             | 350–550     | helicopter       | 3,000–4,500       |
| wolf            | 650–1,000   | rocket           | 10,000–110,000    |
| bear            | 900–1,600   | balloon          | 15,000–25,000     |
| bird-small      | 100–250     | house            | 5,000–10,000      |
| bird-large      | 300–1,200   | shopfront        | 3,000–5,500       |
| fish            | 50–600      | building-tall    | 15,000–120,000    |
| insect          | 5–120       | tower            | 20,000–330,000    |
| creature-small  | 150–900     | tent             | 1,000–2,500       |
| creature-large  | 900–6,000   | bridge           | 5,000–80,000      |
| cup             | 80–130      | scene-street     | 3,000–20,000      |
| mug             | 80–120      | scene-interior   | 2,400–4,000       |
| bottle          | 180–350     | scene-landscape  | 10,000–9,000,000  |
| phone           | 120–170     | tree             | 3,000–25,000      |
| tablet          | 180–280     | bush             | 400–2,500         |
| laptop          | 200–260     | flower           | 150–1,000         |
| monitor         | 350–600     | cactus           | 150–3,000         |
| book            | 150–300     | potted-plant     | 300–1,800         |
| bag             | 250–500     | rock             | 100–3,000         |
| backpack        | 400–550     | mountain         | 300,000–9,000,000 |
| suitcase        | 500–800     | cloud            | 200,000–2,000,000 |
| chair           | 750–1,100   | appliance        | 200–1,900         |
| office-chair    | 900–1,250   | big-cat          | 800–1,300         |
| table           | 700–780     | bin              | 300–1,200         |
| desk            | 700–780     | clothing         | 20–1,500          |
| sofa            | 700–950     | coral            | 50–2,000          |
| bed             | 500–1,100   | fire             | 100–1,500         |
| lamp-desk       | 350–600     | fungus           | 20–400            |
| lamp-floor      | 1,400–1,900 | furniture-low    | 300–1,200         |
| door            | 1,950–2,400 | game-prop        | 20–2,200          |
| window          | 900–1,800   | grass            | 50–2,000          |
| umbrella        | 800–1,100   | large-mammal     | 1,500–6,000       |
| box             | 100–800     | leaf             | 10–500            |
| chest           | 350–700     | livestock        | 600–1,300         |
| tool-hand       | 150–450     | medical          | 20–2,000          |
| kitchenware     | 30–400      | person-baby      | 300–750           |
| instrument      | 200–1,900   | person-seated    | 1,000–1,450       |
| sports-ball     | 60–300      | primate          | 300–1,800         |
| food            | 10–300      | reptile          | 20–1,000          |
| plant-pot       | 300–1,800   | science          | 20–2,000          |
| clock           | 200–400     | screen           | 400–2,000         |
| camera          | 60–150      | small-mammal     | 30–300            |
| headphones      | 150–250     | sports-gear      | 20–2,000          |
| key             | 40–100      | stationery       | 5–400             |
| gift            | 100–500     | storage          | 600–2,200         |
| trophy          | 200–500     | street-furniture | 500–6,000         |
| sign            | 400–3,000   | tool-large       | 500–3,000         |
| bicycle         | 950–1,150   | toy              | 20–900            |
| cargo-bike      | 1,000–1,250 | creature-giant   | 6,000–25,000      |
| water           | 300–30,000  |                  |                   |

The height is the overall height of what is drawn (an animal standing, head up; a car
to its roof). `size` is `null` for symbols and icon views, which have no real size; a
sun, moon or weather symbol is a `symbols` asset.

Human proportions by style (head height ÷ standing height): `flat-cut` and `mono-line`
0.12–0.155 (6.5–8 heads, adults), `shaded-game` 0.14–0.2, `rounded-cartoon` 0.22–0.33;
children +0.04 to +0.08. The checker warns outside these ranges.

## 6. Standard rigs

The rig files are `packages/artboard/src/rig/rigs/humanoid-v1.json` and `quadruped-v1.json`
(exported as `@gladoffice/artboard/rig/library` and again as `@gladoffice/svg/library`; the
checker reads them by path). They are the single source for the checker, the editor's import,
the motion library (section 10) and the platformer fly-through's hero (fly-through.md, 3.1). The
posing maths (motion keys in time, forward kinematics, bone matrices on an asset's text) is one
module beside them, `packages/artboard/src/rig/pose.ts` (`@gladoffice/artboard/rig`), which the
checker imports too.

Angles are degrees, clockwise as SVG (y down), measured from +x: 0 points right (the
facing direction in a side view), 90 down, −90 up. A bone points from its pivot to its
**end**: the pivot of the child the rig names as its `next`, or its own `tip`. A rig gives
each bone its **setup direction** and a tolerance; the asset's drawn setup pose must match
within it, so a motion written once (rotations relative to the setup pose) fits every
character on that rig whatever its proportions.

### humanoid-v1

Side view facing right, or front view facing the viewer. The character's **right** side
(`-r`) is the near side in a side view (drawn in front), and on the viewer's left in a
front view.

| Bone                | Parent        | Pivot at                          | Points to       | Setup dir (side / front) | Tol.    |
| ------------------- | ------------- | --------------------------------- | --------------- | ------------------------ | ------- |
| `root`              | —             | ground under the hips             | — (0 length)    | —                        | —       |
| `hips`              | `root`        | pelvis centre, hip-joint height   | `spine`         | −90 / −90                | 20      |
| `spine`             | `hips`        | waist                             | `chest`         | −90 / −90                | 20      |
| `chest`             | `spine`       | ribcage centre                    | `neck`          | −90 / −90                | 20      |
| `neck`              | `chest`       | base of the neck                  | `head`          | −90 / −90                | 30      |
| `head`              | `neck`        | top of the neck (under the skull) | tip: crown      | −90 / −90                | 30      |
| `upper-arm-l`, `-r` | `chest`       | shoulder joint                    | `forearm-*`     | 90 / 90                  | 25      |
| `forearm-l`, `-r`   | `upper-arm-*` | elbow                             | `hand-*`        | 90 / 90                  | 30      |
| `hand-l`, `-r`      | `forearm-*`   | wrist                             | tip: fingertips | 90 / 90                  | 35      |
| `thigh-l`, `-r`     | `hips`        | hip joint                         | `shin-*`        | 90 / 90                  | 15      |
| `shin-l`, `-r`      | `thigh-*`     | knee                              | `foot-*`        | 90 / 90                  | 15      |
| `foot-l`, `-r`      | `shin-*`      | ankle                             | tip: toe        | 0 / 90                   | 30 / 45 |

- Every bone above is required. Parts are required on `chest`, `head`, both arms' three
  bones and both legs' three bones; `root`, `hips`, `spine` and `neck` may have none.
- **IK** (made by the importer, never written by the drawer): legs `[thigh, shin]` with a
  target at the ankle, knee bending forward; arms `[upper-arm, forearm]` with a target at
  the wrist, elbow bending back. Targets are zero-length root bones
  `foot-l-target`… `hand-r-target` (svg-bones.md, Add IK).
- **Joints must survive the walk poses:** limbs are drawn as shaped segments (a thigh
  wider at the hip, a calf, a knee, an ankle; an upper arm, an elbow, a forearm, a hand),
  each segment overlapping the next with a round end around the joint pivot, so a turn of
  ±60° at the knee and elbow and ±40° at the hip, shoulder and ankle shows no gap. Never
  draw a whole leg as one slab.
- **No exposed joint caps** (P1 review, 2026-11-16: the mono-line presenter, the cartoon
  cat and the goblin looked like jointed mannequins): the seam of a joint is hidden. The
  child segment's rounded end is tucked under the parent segment (drawn before it, inside
  its fill), and an outline follows only the limb's outer sides, never round the joint: in
  outlined styles stroke the outer edges as open side lines (or let the parent's fill cover
  the child's outlined end); in mono-line, where nothing is filled, the side lines of the
  two segments meet without a closing arc at the joint. No circle, ring or contrasting
  disc on a joint. The checker measures how many degrees of visible outline (not covered
  by a filled shape drawn later) ring each limb joint within 12–40 units of its pivot:
  300° or more is an error (`joint`), 270° or more a warning; the two side lines of a
  well-drawn joint show about 120–180°. The pose sheet stays the final judge.
- **Joint recipe** (owner, 2026-11-17, from Fable's redraw of the P1 cat and goblin, which
  pass clean where the earlier drawings failed):
  - every limb segment is a fill without a stroke plus its outline as **two open side
    lines**, each its own `<path>`; no closed outline goes round a joint;
  - **draw the child before the parent** (paw, shin, thigh; hand, forearm, upper arm), so
    the parent's fill covers the child's rounded end tucked under it;
  - a **hidden outline-coloured disc** (filled, no stroke) under knees, elbows and tail
    joints: at rest the two segments' fills and side lines cover it; bent, it shows only on
    the outside of the bend and joins the side lines into one contour, so a turn past 60°
    leaves no gap. It is never visible as a disc;
  - **limb roots hidden** inside the body or clothing (a thigh's top end a round of the
    body colour centred on the hip, under the hem; a shoulder the sleeve's rounded top);
  - **shading continuous across a joint**: each segment's gradient runs across the bone,
    highlight, core shadow and rim bands keep their width and place at the joint, and a
    material change (a hem, a boot top, a bracer) sits mid-segment, never at the joint;
  - the references are the redrawn cat and goblin in the checker's fixtures
    (`tools/svg-assets/tests/fixtures/`);
  - highlights and rim light are **filled shapes, not strokes**: a stroked highlight near a
    joint is outline the checker counts toward the ring (section 9).
- Left and right limbs have the same lengths within 12 %; pivots of a pair coincide in a
  side view within 40 units (the far hip and shoulder may sit a little behind).
- **Masks** (the rig file's `masks`, for blending motions, section 10): `upperBody` is
  `spine`, `chest`, `neck`, `head` and both arms' three bones; `lowerBody` is `root`, `hips`
  and both legs' three bones.

### quadruped-v1

Side view facing right; the right legs (`-r`) are the near legs.

| Bone                    | Parent          | Pivot at                     | Points to       | Setup dir | Tol. |
| ----------------------- | --------------- | ---------------------------- | --------------- | --------- | ---- |
| `root`                  | —               | ground under the body centre | —               | —         | —    |
| `body`                  | `root`          | centre of the torso          | `neck`          | 0         | 25   |
| `neck`                  | `body`          | base of the neck (withers)   | `head`          | −45       | 40   |
| `head`                  | `neck`          | skull base                   | tip: nose       | 0         | 45   |
| `jaw` (opt.)            | `head`          | jaw hinge                    | tip: chin       | 0         | 45   |
| `ear-l`, `ear-r` (opt.) | `head`          | ear base                     | tip: ear tip    | any       | —    |
| `tail-1` (opt.)         | `body`          | tail base                    | `tail-2` or tip | any       | —    |
| `tail-2` (opt.)         | `tail-1`        | middle of the tail           | tip: tail end   | any       | —    |
| `upper-front-l`, `-r`   | `body`          | shoulder                     | `lower-front-*` | 90        | 35   |
| `lower-front-l`, `-r`   | `upper-front-*` | elbow                        | `paw-front-*`   | 90        | 35   |
| `paw-front-l`, `-r`     | `lower-front-*` | wrist                        | tip: toe        | 0         | 40   |
| `upper-hind-l`, `-r`    | `body`          | hip                          | `lower-hind-*`  | 90        | 35   |
| `lower-hind-l`, `-r`    | `upper-hind-*`  | knee                         | `paw-hind-*`    | 90        | 35   |
| `paw-hind-l`, `-r`      | `lower-hind-*`  | hock                         | tip: toe        | 0         | 40   |

- Required: `root`, `body`, `neck`, `head` and all twelve leg bones; parts are required
  on `body`, `head` and every leg bone. Optional bones (`jaw`, ears, tail) are used by a
  motion when present and skipped when not. `tail-2` needs `tail-1`.
- IK: each leg `[upper, lower]` with a target at the paw's pivot.
- **Masks** (section 10): `upperBody` is `neck`, `head`, `jaw`, the ears and the tail (what
  does not carry the weight); `lowerBody` is `root`, `body` and the twelve leg bones.
- The standard poses assume the hind knee (between `upper-hind` and `lower-hind`) points
  forward and the front elbow back. A drawing whose hind leg bends the other way (the
  cartoon convention of the trotting dog, `tools/svg-assets/tests/fixtures/
animals-dog-trot-flat-cut.svg`) ships per-asset overrides for the poses it uses.
- The trotting dog sample (`apps/svg/samples/files/svg-character-dog-trot.svg`) is the
  reference: its `spine`, `neck`, `ear-1/2`, `tail-1/2`, `upper/lower-front/hind-l/r`
  bones map one to one (`spine` → `body`; ears are one chain there, two optional bones
  here).

### Extra bones and other creatures

- Extra bones (`x-…`) hang from any bone: hair, a ponytail, a cape, a scarf, a sword, wings
  on a quadruped dragon. Motions leave them at rest; the editor lets a user key them.
  **One exception, a ball or wheel on the ground** (owner decision, 2026-11-25, the soccer
  player's ball): an extra bone that hangs from the rig's root and whose id has the word `ball`
  or `wheel` (`x-ball`, `x-front-wheel`) rolls while a travelling motion moves the root: it
  turns clockwise by the travel divided by its radius, the distance from its pivot (the
  centre) to its tip (a point on the rim), so the prop rolls and no longer slides. Its parent,
  pivot and tip are the whole contract; there is no new field.
- **Held props** (P1 review, 2026-11-16: the knight's sword swung forward like a lance in
  the walk): a prop held in a hand (`x-` bone on `hand-l`/`hand-r`) turns with the arm in
  every motion. A long one (more than 1.5 forearms: a sword, a staff, a spear) on a walking
  character is drawn sheathed or slung (its bone on `chest` or `hips`), **or** held in the
  hand pointing down (both are fine; Astra A/B and GUIDE-v2, 2026-11-17). The walk plays
  each key and its mirror, so the standard arm swing turns a held prop through about 65°,
  more than the 60–120° band: in practice a long prop on a walking character is sheathed or
  slung; a held one needs walk pose values that keep it in the band in both halves (a
  per-asset value on a `-r` bone moves to the `-l` side in the mirror). The checker warns
  (`held-prop`) when the prop points away from down (outside 60–120°, more than 30° from
  straight down) in the setup pose or a shipped walk pose or its mirror.
- **Proportion landmarks** (GUIDE-v2, 2026-11-17; warnings for the pilot rounds, then
  errors; `lib/proportions.mjs`): in the setup pose with the arms hanging, the shoulder,
  elbow, wrist, crotch (the hip pivot minus 0.03 H), knee and fingertip heights, as
  fractions of the standing height H (ground to crown, without hats or props on `x-`
  bones), lie within ±0.03 H (±0.04 in rounded-cartoon) of the style's row of GUIDE-v2's
  proportion table: realistic for flat-cut and mono-line, heroic (6–7 heads) for
  shaded-game unless the head is a fifth of H or more (stocky, 5–6 heads), cartoon for
  rounded-cartoon (`landmarks`); the wrist is level with the crotch within ±0.03 H
  (`wrist-crotch`); upper arm + forearm is 0.92–1.08 × the shoulder-to-crotch height
  (`arm-frame`); in no shipped pose is an upper arm within 10° of horizontal with the
  elbow bent under 30° (`stiff-arm`). Children skip the row check; the fantasy classes are
  exempt. Owner verdict behind it (2026-11-17): arms that "look too long" are usually
  short legs and low shoulders (the A/B presenters: crotch 0.43–0.45 H against 0.48,
  shoulder 0.76 against 0.80), so the frame is checked, not only the arm. These replace the
  earlier `arm-length` warning.
  Owner decisions on the proportion table (2026-11-17): fingertips in flat-cut and
  mono-line at 0.38–0.41 H (slightly above real anatomy); a **chibi** row for
  rounded-cartoon heads of a third of H or more (2–3 heads: crotch and wrist 0.25–0.33 H,
  shoulder 0.50–0.65, elbow 0.38–0.48, fingertip 0.20–0.28, hip 0.28–0.36, knee
  0.12–0.17); shaded-game is **heroic, 6–7 heads** (head 0.143–0.167 H; the head share is
  itself a landmark, so a 5.6-head knight warns). Heroic 6–7 heads is for human heroes: a
  species that is short by nature, the dwarf (size class `character-small`), keeps its 4–4.5
  heads (owner decision, 2026-11-25: `people-dwarf-warrior-shaded-game` is 4.2 heads, not 6–7).
- **Hands and shoulders** (owner, 2026-11-17, the "looks long-armed" review; warnings,
  fantasy classes exempt): a hand (wrist to fingertips, as drawn) is about 0.75–0.85 × the
  head's height in realistic figures, the palm in proportion (`hand-size`: 0.4–0.95 as
  measured, 0.25–0.95 in shaded-game, whose helmets and hoods enlarge the measured head,
  0.45–0.60 in rounded-cartoon, GUIDE-v2's cartoon row: wrist to fingertip,
  forward of the wrist, so a root hidden under the sleeve does not count; Dot's P3
  report, 2026-11-17); at rest the hands hang close to the body, in a front view
  within 0.15 of the head's width of the body (`hand-hang`); in a front view the
  shoulders are about 2–2.5 head widths for adults (`shoulder-width`: 1.8–2.6, children
  1.4–2.3, rounded-cartoon 1.1–2.0). Calibration: the two A/B presenters the owner called
  long-armed warn (splayed hands, one with wide shoulders); the redrawn presenter and the
  golden masters pass.
- **Limbs taper** (Astra A/B, 2026-11-17): wider at the root, narrower toward the hand and
  foot, with a calf and a forearm shape; never equal-width tubes. The taper is inside the
  segments; at each joint the two widths match (within 15 %). [review]
- A creature that fits neither rig (a bird, a fish, a snake, a slime) uses `rig: "parts"`
  with its own bones and hints.

### Poses

A pose is `{ "<bone>": <degrees> }`: rotations relative to the setup pose, in the parent
bone's space (svg-bones.md), plus `"hips.y"` (humanoid) or `"body.y"` (quadruped) as a
fraction of the leg length (hip pivot to ground; negative is up) and `"hips.x"` or
`"body.x"` the same way along x (negative is back: a sit moves the hips back over a
seat). A pose may give
`bonesFront`, the values for the front view (a raised arm turns the other way there). Bones not named stay at
setup. The standard poses are in the rig files (`poses`); an asset's `poses` entry lists
the ones it ships and overrides single values when its build needs it. The checker's
`--pose <id>` writes the posed drawing for review, standing on its lowest foot or paw as
the motion library plants it (forward kinematics, then the whole pose moved so the lowest
foot touches the ground; P1 review: previews no longer float). A pose is only for the
views its rig entry lists (`views`; the walk keys and `sit` are side and three-quarter):
`--pose` refuses one whose views leave out the asset's view with a clear error, and
review tooling poses an asset only in the poses it ships for its view (`posesFor` in
`tools/svg-assets/lib/pose.mjs`), never in a default it does not declare (a front view
posed with side-view walk keys shows false crossed legs; joint audit, owner, 2026-11-19).
**Feet on the ground in
every shipped pose** (checker `pose-ground`): once the lowest foot or paw stands on the
ground, no other part of the drawing (a tail, a sword, a cape, the body of a sitting
figure) goes more than 3 units below it, in each walk key and in its mirror (`-l` and `-r`
swapped, as the motion library plays the second half of the cycle; a held prop such as a
pulled suitcase must clear the ground on both sides; owner, 2026-11-17); fix the drawing or give the pose an override. The motion library
(section 10) is made of these poses as keys; mirrored keys swap `-l` and `-r`.

- humanoid-v1: `walk-contact` (heel strike, near leg forward), `walk-down` (the support
  knee bends), `walk-passing` (the swing knee lifts forward), `walk-up` (the support heel
  rises, the swing leg reaches), `wave` (near arm raised, front or side: the upper arm 45° above horizontal (front
  view 30°), the elbow bent 60° (front 70°), the forearm near vertical, the hand above the head, the head tilted 6°
  toward it; owner, 2026-11-17, replacing a nearly straight raised arm; a big-headed
  side-view character ships its own wave values so the hand clears the face), `sit`; the
  platformer hero's rest and jump poses (fly-through.md, 3.1): `idle` (the setup pose: no values; side, front and
  three-quarter) and, for the side and three-quarter views, `jump-crouch`, `jump-up`,
  `jump-down` and `land` (the `jump` motion's keys at 300, 450, 650 and 1000 ms: the crouch,
  the push, the flight, the landing). An asset ships one when its body does not rest or jump
  like the rig's: a swimmer lying along the water ships all five as its stroke, so the hero it
  becomes rests flat. An asset that ships none has the rig's, as it has the rig's `wave`.
- quadruped-v1: `trot-reach` (near front and far hind legs forward), `trot-passing`,
  `sit`.

Each standard pose lists its **contact** feet (`contact` in the rig file): the feet or
paws on the ground in that pose. humanoid-v1: `walk-contact`, `walk-down`, `wave`, `sit`,
`idle`, `jump-crouch`, `jump-up` and `land` both feet, `walk-passing` and `walk-up` the support
foot `foot-r`, `jump-down` none (the flight); quadruped-v1:
`trot-reach` and `sit` all four paws, `trot-passing` the two stance paws `paw-front-r` and
`paw-hind-l`. After the preview's grounding, each contact foot's lowest point is within 3
units of the ground (checker `contact`); an asset meets it with pose values for its own
leg lengths, as Fable's cat does for `trot-reach`.

The built-in pose **`sweep`** is not shippable (an asset may not list it); `--pose sweep`
writes it and the `rom-sweep` check uses it. It holds one extreme of the range of motion
below, both sides at once: humanoid thigh −60, shin +100, foot −30, upper arm −120,
forearm −90, hand +30, spine −10, head −30; quadruped upper legs −30, lower legs +62, paws
−30, neck −40, tail links +30.

### Construction (asset-craft study, 2026-11-17)

Rules for **making** a rig-ready asset, from the asset-craft study (Fable's redraws, the
P1 review and cut-out practice; GUIDE ids in brackets). The checker rule follows each one.

- **Every foot on the ground** (C13): in the setup pose each foot's or paw's lowest point
  is within 3 units of `ground`, not only the lowest of them (`foot-ground`, error).
- **Legs fit the hips** (P5, humanoid): thigh + shin + ankle-to-sole equals the hip pivot's
  height above the ground within 3 % (`leg-fit`, warning). Draw limbs straight, or bent at
  most 10°, and only the rig's way (C12, P6): the knee forward and the elbow back
  (`bend-side`: an error for humanoid side and three-quarter views; a warning for
  quadrupeds, whose hind stifle points forward and front elbow back, because cartoon dogs
  bend the hind leg the other way and ship overrides). The sole is flat between heel and
  toe (C14, review).
- **Quadruped foot types** (P6): decide the foot first. Dogs, cats and foxes are
  digitigrade: `paw-hind` starts at the hock (the "backward knee" is the ankle) and is the
  long foot segment plus the paw; `paw-front` starts at the wrist. Horses, cows and deer
  are ungulate: the paw bone is pastern plus hoof. Bears and people are plantigrade, with a
  flat sole. Cartoon animals may stand on flat feet: rig the design, not the anatomy.
- **The pivot is inside both pieces** (C3, C6, J4): a disc of radius 0.4 × the joint's
  half-width round each pivot (the half-width measured across the child's bone at the
  pivot, the smaller of the child's and the parent's) is inside the child's fill and inside
  the fill of its drawn ancestors (`joint-disc`; 12 points round the disc). An error at the
  shoulder, elbow, hip and knee (a quadruped's upper and lower leg joints), a warning at
  the wrist, ankle, paw and tail. The waist, neck and head are reviewed on the pose sheet
  instead (nearly every P1 drawing overlaps them loosely; the torso pieces overlap at the
  waist, C6). Bones with no filled shape (mono-line) are skipped.
- **Child before parent** (C9): within a limb the child's groups come before the parent's
  (`limb-order`, warning), as the joint recipe above says.
- **Gradients belong to one part** (J7): a gradient is used by the shapes of one bone only,
  so its shading turns with that part (`gradient-scope`, error).
- **Held props** (C16): the prop's pivot, the grip, is inside the hand's fill
  (`prop-grip`, warning).
- **Tone ramps** (section 3): a swatch's `shade` and `deep` tones are darker than its base
  and `light` is lighter, in CIE L* (`tone-ramp`, warning).
- **Far limbs are darker** (C11): in side and three-quarter views the far limbs (`-l`) use
  the `shade` tone, a mean fill lightness at least 8 CIE L* below the near limbs' (`-r`;
  area-weighted, a gradient counted at its stops' mean) (`far-tone`, warning; not for the set
  styles, section 4).
- **One skin** (owner, 2026-11-18, the 6.2 A/B redraws; not shaded-game, which models form
  through value): skin uses at most two tones, the `skin` base and its `shade`; every fill in
  the `skin` swatch stays within 12 CIE L* and 10° of hue of the base, so the far side is one
  modest step darker (8–12 L*, with `far-tone`) and never a second person's skin
  (`skin-consistency`, warning; not for the set styles, section 4). No small patch of another skin tone on a hand or an arm:
  thumbs and knuckles show by the silhouette or one inner line, never a coloured oval; a fill
  under 2 % of the head's box in another skin tone there warns (`skin-blob`). At a 120 px
  thumbnail hands and skin read clean (review; also no isolated highlight or shadow blobs on
  the face).
- **Vehicles are side profiles** (owner, 2026-11-18): every vehicle is drawn in pure side
  view, no perspective and no three-quarter view, its wheels separate round parts turning
  about their own hub, so a video can drive it across the frame. Each `wheel` bone's largest
  fill is round (a ring-shaped tyre is judged by its outer circle), its pivot sits on the hub, and all wheels stand on one ground line
  (`vehicle-view`, warning; a three-quarter body on side-view wheels is left to review).
- **Wheels stay planted** (owner, 2026-11-18, Dot's R1 report: a body that bounces or
  tilts carried its wheels off the ground): in a part position of a `vehicles` asset, a
  wheel or gear bone (an id with the word `wheel`, `wheels` or `gear`: `wheel-front`,
  `wheels`, `landing-gear`) follows its ancestors along x only. A drive (`translateX`) carries the wheels; a bounce, bob, ride or
  rock of the body or a car (its `translateY` or `rotate`) does not lift or tilt them, so
  they stay on the ground line, each turning only about its own hub (its own hint, the
  spin). The body moves over its wheels as on its springs. The bone tree stays as the
  metadata gives it (the wheels hang from the body, so a drive moves them); no extra bone
  is needed. The ground line is never moved to fit a position. `--part` (section 9) builds
  part positions this way; there `ground` and `vehicle-view` hold as in the setup. Review:
  at each end of a bounce or tilt the body still sits on its wheels (the arches over the
  tyres, no gap and no tyre through the body).
- **Aircraft may leave the ground** (coordinator decision, 2026-11-18): at rest an aircraft stands on its
  wheels or landing gear, on the ground line, like any vehicle (the setup is checked as
  always). A motion that takes it off the ground is declared in the hint of the bone it
  moves, by one of the words `retract` (`retracts`), `take-off` (`takeoff`), `flight` or
  `lift off` (`lift-off`, a rocket): `"scaleY 1..0.1 (retract)"`, `"rotate 0..90 retract
into bay"`, `"translateY -40..0 (take-off)"`. No new field: the hint is the declaration,
  in the asset's own metadata. In a part position that moves such a bone, the wheels and
  gear are exempt from ground contact: `ground` and `vehicle-view`'s one ground line are
  not checked there (`--part-position --moved <bone>`, section 9), and a bone moved by a
  take-off or flight hint carries its wheels and gear instead of leaving them planted.
  Every other position stays strict: a taxi bounce plants the gear, and the road vehicles'
  planted wheels are unchanged. Only `vehicles` assets.
- **A root that moves itself** (owner, 2026-11-18): a `parts` asset that stands on the
  ground (a numeric `ground`) and is not a vehicle may move its whole drawing: a bob, hop,
  settle or bounce, or a rock or tilt on two feet. The declaration is the hint of its root
  bone (a bone with no parent): a `translateY a..b` or `rotate a..b` range, as in
  `"translateY -8..0 (settle)"` or `"rotate -4..4 (shake)"`. No new field. In a part
  position that moves such a root (`--part-position --moved <root>`, section 9), `ground`
  is not checked: the whole object leaves or rocks on the ground line by design. Every
  other case stays strict: the setup still stands on the ground line; a child bone, a
  root's `translateX` or `scale`, a root without a range and every `vehicles` asset (whose
  wheels stay planted, above) are checked as always. Every other rule, `bounds` and
  `padding` among them, still applies in the exempt position.
- **Materials away from joints** (J6): a cuff, hem, boot top, glove edge or colour band
  starts at least 0.2 × the segment's length from either pivot (review).
- **Range of motion** (P2, J11): every joint survives these extremes with no gap and no
  ring (relative to setup, degrees). The `sweep` pose holds one extreme of each; posed, the
  `joint` ring and `joint-disc` rules run again on the posed geometry and report as
  warnings naming the pose (`rom-sweep`).

  | Humanoid joint       | Range       | Quadruped joint       | Range      |
  | -------------------- | ----------- | --------------------- | ---------- |
  | hip (thigh)          | −90 to +30  | shoulder, hip (upper) | ±30        |
  | knee (shin)          | 0 to +110   | elbow, knee (lower)   | 0 to +62   |
  | ankle (foot)         | −36 to +20  | wrist, hock (paw)     | −30 to +26 |
  | shoulder (upper arm) | −150 to +45 | body                  | −28 (sit)  |
  | elbow (forearm)      | −90 to 0    | neck                  | ±40        |
  | wrist (hand)         | ±35         | tail, each link       | ±30        |
  | spine, chest         | ±10         |                       |            |
  | neck, head           | ±30         |                       |            |

- **The joint audit's static rules** (owner, 2026-11-19; the strict screen of every rigged
  library drawing in the editor's own motions, `tmp/svg-assets-lib/joint-audit`). Measured
  on the geometry of the setup, a shipped pose or one test bend, never by rendering
  (`lib/joint-audit.mjs`):
  - **A held prop hangs from the hand** (`held-prop-on-body`): an extra bone whose paint
    shares at least 24 units² with a hand's paint in the setup (within 2 units) is held, and
    it hangs from that hand, its forearm or upper arm; hung from a body bone, every motion
    that moves the arm leaves it behind (a warning), and when a shipped pose already takes
    the hand off it, an error. Worn pieces are not held, whatever touches them: an extra bone
    named for a cape, cloak, scarf, bag, backpack, satchel, purse, apron, hair, belt, quiver,
    sheath, hat, helmet, hood, robe, coat, strap, glasses, mask, towel, sash, shawl, poncho,
    tabard, pouch, vest and the like, and a weapon, coil or instrument (sword, dagger, axe,
    rope, whip, bow, shield, guitar, lute, horn) hung on the torso (root, hips, spine, chest,
    neck): a sheathed sword, a rope on the belt, a slung guitar.
  - **No knee drawn bent backward** (`knee-bent-backward`, error; humanoid side and
    three-quarter views): the editor keeps a drawn bend unless the leg is straight, the knee
    within 2 % of the leg off the hip–ankle line (`asset-import.ts`, `isStraight`), so a knee
    drawn even 3° backward bends backward in every motion and the IK grows it (13° in idle).
    Draw the knee on the line or ahead of it. Bends over 10° stay with `bend-side`.
  - **No ring at a bent joint** (`wide-joint-disc`, `hem-on-joint`, warnings; the humanoid
    elbow, knee and ankle, the quadruped's lower legs and paws): the child is turned about
    its pivot to test bends within its range (elbow −30, −60, −90°; knee 30, 60, 90°; ankle
    −30, +20°; a quadruped's lower leg 30, 60°, paw −30, +26°), and the audit's ring is
    measured round the pivot: the 10° bins, 13–39 units out, where the topmost paint is the
    joint's outline (a stroke, or a fill in the `outline` swatch, of the child or the parent).
    A bend past 320° rings the joint when it is 40° more than the setup, or when the setup
    already reaches 320° (a ring made by fills, which the stroke-only `joint` rule does not
    count). Calibrated on the audit: Fable's references stay at 310° or less, and a joint at
    exactly 320° bent was cleared by it (person surprised). When an
    `outline`-swatch disc sits on the pivot wider than the limb's half-width, it is
    `wide-joint-disc` (shrink the disc to the half-width); otherwise `hem-on-joint`: a
    sleeve or trouser hem, a cuff or a boot top on the joint (move it 0.2 × the segment from
    the pivot, or draw the end open).
  - **Hair under the hat** (`hair-above-hat`, error; humanoid): with a worn hat (an extra
    bone named hat, cap, helmet, hood, beanie, turban, bandana, beret, cowl or hard hat whose
    fill overlaps the top half of the face: the head's `skin` fills), hair that is the
    topmost fill above the hat's crown (the top of its fills, column by column, every 2
    units) covers at most 100 units². Hair is a fill in the `hair` swatch, a hair, bun,
    ponytail, braid, pigtail, fringe or locks bone, or another head fill that reaches above
    the face. A hat held in the hand or worn low is not judged.
  - No exceptions: every asset that fails `knee-bent-backward` or `hair-above-hat` fails the
    check. The twelve library drawings that failed them when the rules came in (the
    pending-redraw list of 2026-11-19) are clean since the Fable redraws (batch F2).

- Later, for review: joint width, round ends, the side-view draw order, the sole against
  the motion engine, seam bands, gradient axes, the value plan, subpaths near a joint, the
  smallest detail, balance and hidden shapes stay with the pose sheet until the checker
  measures them.

## 7. Where the files live, and how the editors use them

- **Files:** assets are delivered in batches, checked, and kept in a release pack
  (`svg-library`, like the template pictures: docs/spec/architecture.md, Large files
  outside git), fetched by `bun run assets:fetch`, and served from the template site
  beside the SVG samples (`https://tmpl0.gladoffice.com/svg/library/bundles/<category>--<style>.json`,
  one bundle per category and style holding its assets' SVG text, and one index built from
  their metadata; section 14). No third-party
  host. Hosts load the index or a bundle only when the user opens the asset
  source; nothing of the library enters an initial bundle or a first open
  (`tools/check-web-build.mjs`).
- **SVG Vector editor:** opening an asset builds the rig, and the Bones panel's Motion
  menu applies the rig's motions (section 11). Saving writes the editor's own file
  (svg-editor.md, File format), which keeps the swatches and `data-gladoffice-swatch`.
- **Swatch panel** (SVG Vector editor; a later branch): the asset's swatches as chips;
  changing one recolours every element that names it (section 3), undoable.
- **Design, Slides, Website & App and Video:** today an asset is placed as one SVG picture
  (svg-editor.md, SVG assets). Later (a separate branch) it is inserted as native vector
  groups, one group per bone group, so recolour by swatch and per-part motion work there
  too.

## 8. Later, without breaking assets (Beta)

- **Swappable parts** (expressions, mouth shapes, hands): a bone group may carry
  `data-gladoffice-slot="<slot>"` and `data-gladoffice-skin="<name>"`; the groups of one
  slot are alternatives, the first visible by default. Assets without slots are unchanged.
- **Mesh deformation:** a part may later carry weights for several bones in the
  metadata (`weights`), keyed by element id; readers that do not know it bind the part
  rigidly to its bone group, as today.
- Both are additive (new attributes and metadata fields); `format` stays 1 unless an old
  reader would draw an asset wrongly.

## 9. The checker

`node tools/svg-assets/check.mjs <file.svg | folder> [--json] [--report <file.md>]
[--pose <pose id> --out <file.svg>]` — Node 20 or later, no dependencies, no network. It
checks each asset against sections 1–6 and prints one short report per asset: `PASS`,
`PASS with warnings` or `FAIL`, then the problems, each with the rule and where. The exit
code is 1 when any asset fails and 2 when there is no asset to check. `--pose` writes the asset in a standard pose (its
overrides applied) for review in a browser; a pose that is not for the asset's view
(section 6, Poses) is refused with exit code 2 and no file written.

Part positions (section 2) of a `parts` asset:

- `--part <bone>=<kind>:<value>[,<bone>=<kind>:<value>…] --out <file.svg>` writes the
  asset in that part position for review, as `--pose` does (a transform on each moved bone
  group). Kinds: `translateX`, `translateY` (units), `rotate` (degrees, about the bone's
  pivot), `scale`, `scaleX`, `scaleY` (about the pivot). Children follow down the bone
  tree; a vehicle's wheels stay planted (section 6, Construction). Opacity, fade and
  draw-on positions are not geometry: the drawer keeps or leaves out the shapes.
- `--part-position` checks a file as a part position (a posed copy), not as a deliverable:
  the copy `--part … --out` writes (a `transform="matrix(…)"` on each moved bone group) or one
  with its geometry written out. In this mode only, a `matrix(…)` transform on a bone group is
  accepted and the shapes inside are measured where it puts them (`bounds`, `ground`,
  `padding`…); any other transform, on a shape or a group that is no bone group, is still the
  `transform` error, and the file itself (the setup) never carries one (owner decision,
  2026-11-25: the review of Duet's first delivery found `--part … --out` writing a file its own
  `--part-position` refused). Each bone's pivot is read through the same matrix (its group's,
  or its nearest ancestor's), so `pivot` finds a child's hinge where its moved parent put it.
  The file's name must still be the asset's id (`[id]`): write each
  position to its own folder, `--out pos/<position>/<id>.svg`. Every rule applies as usual, except that for an asset
  with `"start": "empty"` the rules that need a drawing are skipped: `empty`, `padding`,
  mono-line's "nothing is stroked" and the unused-swatch warnings. So a blank or nearly
  blank start is accepted only where the asset declares it, and the asset checked without
  the flag (its setup) must still show the whole drawing.
- `--moved <bone>[,<bone>…]` (with `--part-position`) names the bones the position moves.
  When one of them is a `vehicles` bone whose own hint declares a lift-off (section 6,
  Aircraft may leave the ground), `ground` and `vehicle-view`'s one ground line are
  skipped; when one of them is the root of a grounded `parts` asset whose own hint is a
  `translateY` or `rotate` range (section 6, A root that moves itself), `ground` is
  skipped; for any other bone nothing changes.

Errors: whatever a browser's strict XML parser refuses, and any `<?…?>` but the XML
declaration (`xml`; an `<?xml-stylesheet?>` loads an outside file; `check.test.mjs`,
`what a strict XML parser refuses fails, and so does an outside style sheet`); the root and viewBox, the metadata and every field of section 2, unknown or
forbidden elements and attributes, transforms, text and external references, colour
formats, a colour without its swatch or not equal to it, the swatch count and ids, bone
groups (unknown bone, nested bone groups, painted shapes outside a bone group in a
standard rig), the rig's bones and parents, pivots and tips present, setup directions
within tolerance, pivots on the drawing (inside the parts of the bone or its parent),
parts on the required bones, extra bones' ids and parents, poses known, sizes, more than
one decimal, the ground line, the scale class and range, a humanoid's drawn height against
2 mm per unit, the style's stroke rules (mono-line one width, flat-cut no outline on
filled shapes beyond three widths, no gradients outside shaded-game and the two Kenney set
styles; the `humaaans` and `open-peeps` set styles follow flat-cut's; a shaded-game figure
with all four of the swatches skin, cloth, leather and metal, `materials`, section 3; the
isometric rules `iso-faces` and `iso-angle` and the hand-drawn rules `hand-path`,
`hand-stroke` and `hand-palette`, section 4),
padding (section 5),
exposed joint caps (section 6, 300° or more), parts below the ground in a shipped pose
(section 6, Poses); from the asset-craft study (section 6, Construction): a foot or paw
off the ground in the setup pose (`foot-ground`), a humanoid limb drawn bent the wrong way
(`bend-side`), an uncovered shoulder, elbow, hip or knee (`joint-disc`), a gradient shared
by two bones (`gradient-scope`); from the joint audit (section 6, Construction): a held prop
that a shipped pose takes the hand off (`held-prop-on-body`), a knee drawn bent backward
(`knee-bent-backward`), hair above a worn hat (`hair-above-hat`); a `start` field that is not `"empty"`, not on a `parts`
asset, or with a painted shape on a bone that does not open from nothing (`start`).

The checker reports `stroke-width` when an inherited or local weight, measured after the
part matrix on a 1000-unit longer side, exceeds 28 for mono-line, 14/8/4 from widest to
narrowest for flat-cut, or 20 for rounded-cartoon, except for object strokes (section 4).

Warnings: proportions by style (head ÷ height, legs ÷ height; none for the set styles,
section 4), limb pair lengths, a
file over half its size limit, a joint ring of 270–299°; from the asset-craft study: a
contact foot off the ground in a shipped pose (`contact`), a quadruped leg bent the other
way (`bend-side`), leg length against hip height (`leg-fit`), a limb's child drawn after
its parent (`limb-order`), an uncovered wrist, ankle, paw or tail joint
(`joint-disc`), a grip outside the hand (`prop-grip`), a tone that does not ramp
(`tone-ramp`), two of a shaded-game figure's skin, cloth, leather and metal under 30 L* apart (`material-spread`, section 3), far limbs not darker (`far-tone`; not for the set styles, section 4), a ring or open joint in the `sweep`
pose (`rom-sweep`); from the joint audit: a held prop hung from a body bone
(`held-prop-on-body`), a ring at a bent joint (`wide-joint-disc`, `hem-on-joint`).

Severities were set on the P1 delivery, the fixtures and Fable's references
(calibration of 2026-11-17): a rule that failed a good
drawing became a warning. `contact` fails every P1 character with the standard pose
values, so it warns until the assets ship their own contact values; `joint-disc` failed
good drawings only at the wrist, ankle, paw and trunk joints.

## 10. Motion library

The motions of each standard rig are one JSON file beside the rig,
`packages/artboard/src/rig/motions/<rig>.json` (`@gladoffice/svg/library`, `MOTIONS`), loaded
with the SVG Vector editor or the platformer fly-through's hero picker, never in an initial bundle.
The code that applies them (`apps/svg/src/library/motion.ts` with its pixel clips, `clips.ts`,
and the `ApplyMotionCommand` the Motion menu runs) loads with the Bones panel, the frame
sequence export or the agent's animation checks, never at the SVG Vector editor's first open
(`SVG first open holds no motion library`, `tools/tests/check-web-build.test.mjs`). The Bones
panel's chunk holds it (the path flattener it shares with the boolean ops is in their `region`
chunk), and it is one of the editor's on-use parts (`onUseAfterOpen` in
`apps/web/src/shell-registry.ts`), so the installed app keeps it for a first use offline.

```json
{
  "rig": "humanoid-v1",
  "motions": {
    "walk": {
      "views": ["side", "three-quarter"],
      "duration": 1000,
      "loop": true,
      "mirror": true,
      "travel": true,
      "keys": [
        { "time": 0, "pose": "walk-contact", "contact": ["foot-r", "foot-l"] },
        { "time": 125, "pose": "walk-down", "contact": ["foot-r"] },
        { "time": 250, "pose": "walk-passing", "contact": ["foot-r"] },
        { "time": 375, "pose": "walk-up", "contact": ["foot-r"] }
      ]
    }
  }
}
```

- A motion has an id (the key), the `views` it supports, a `duration` in ms (one cycle of
  a loop, or the whole of a once motion), `loop` (true: it repeats; false: it plays once
  and holds its last key), and `keys`.
- A key has a `time` in ms and its values in the pose language of section 6: a standard
  `pose` of the rig (with the asset's own overrides for that pose), and `values` on top of
  it (bone rotations relative to setup, `<bone>.x` and `<bone>.y` as fractions of the leg
  length). In the front view `valuesFront` replaces `values`, and a pose's `bonesFront`
  its `bones`. A bone a key does not name is at setup.
- `contact`: the foot (or paw) bones on the ground at that key. A foot is **planted**
  between two keys that both list it.
- `ease`: how the values go from this key to the next: `smooth` (the default: a
  Catmull-Rom curve through the neighbouring keys, so a cycle has no corners), `linear`,
  `inOut` (eases out of this key and into the next) or `hold`.
- `mirror: true`: the keys are the first half of the cycle; the second half repeats them
  half a duration later with every `-l` and `-r` swapped (bones and contacts).
- `travel: true`: the character moves forward (the rig's root bone along +x) at the speed
  its planted feet give, measured with this character's own leg lengths, so feet do not
  slide; otherwise it stays in place. The sprite sheet of the Frame sequence export draws
  it in place with the speed in its JSON (svg-editor.md, Export).

The motions (view lists; a motion is offered only for the asset's view):

| Rig          | Motion | Views                      | Kind                                                     |
| ------------ | ------ | -------------------------- | -------------------------------------------------------- |
| humanoid-v1  | `idle` | side, front, three-quarter | loop 3 s: breathing, a slight head and arm drift         |
| humanoid-v1  | `walk` | side, three-quarter        | loop 1 s, mirrored, travels: contact, down, passing, up  |
| humanoid-v1  | `run`  | side, three-quarter        | loop 0.7 s, mirrored, travels, with a flight phase       |
| humanoid-v1  | `wave` | side, front, three-quarter | once 2.4 s: raise the near arm, wave twice, lower it     |
| humanoid-v1  | `sit`  | side, three-quarter        | once 1.2 s: hips back and down onto a seat, feet planted |
| humanoid-v1  | `jump` | side, three-quarter        | once 1.4 s: crouch, push, flight, land, recover          |
| humanoid-v1  | `talk` | side, front, three-quarter | loop 2.4 s: head nods and hand gestures (no jaw bone)    |
| quadruped-v1 | `idle` | side                       | loop 3 s: breathing, head and tail                       |
| quadruped-v1 | `walk` | side                       | loop 1 s, mirrored, travels: a trot at walking pace      |
| quadruped-v1 | `run`  | side                       | loop 0.6 s, mirrored, travels: a fast trot with flight   |
| quadruped-v1 | `sit`  | side                       | once 1.2 s: to the rig's (or the asset's) `sit`          |

The `jump` motion's keys at 300, 450, 650 and 1000 ms are the rig's poses `jump-crouch`,
`jump-up`, `jump-down` and `land` (section 6, Poses), so an asset's own values for them play
in the editor as they do in the platformer. The other keys of `jump` and the whole of `idle`
(a slight breathing about the setup pose) are values.

**Applying a motion** (`applyMotion` in `apps/svg/src/library/motion.ts`, pure) to a
document opened from an asset (section 11):

- It starts at the playhead. A loop fills to the document's end (at least one cycle; the
  last may be cut there); a once motion takes its duration. The document's duration grows
  when the motion does not fit.
- The keys are sampled once per frame (the document's fps) with forward kinematics on
  this character's own bones: rotations added to the setup pose, lifts and shifts times
  its leg length (the rig's root pivot is on the ground).
- **Planted feet stay put.** Each foot has a sole on the ground in the setup pose, taken
  from its drawing (the shapes attached to the foot or paw bone): the heel and the toe are
  the back-most and front-most points of the drawn bottom edge, so a shoe that reaches past
  the bone's tip rolls over its own toe (joint audit, 2026-11-19: drawn toes went 10–20
  units below the ground at toe-off). A foot with nothing drawn on it has its toe under its
  tip and its heel behind its ankle by 0.3 of the ankle-to-tip distance. While planted,
  whichever of heel and toe is lower stays where the foot landed (a heel strike rolls over
  the heel, a push-off over the toe). Between plants the correction fades from one to the
  next, and no point of a foot's or paw's drawing (or, with nothing drawn, its sole or tip)
  goes below the ground, or below its own sole where the setup draws it lower.
- **The body comes down to its legs.** Where a planted leg cannot reach its foot (a
  straight leg swung forward, a trot key that lifts the body), the bone the legs hang from
  (`hips`, `body`) goes down until every planted leg reaches its foot at 99 % of its length
  at most; the drop eases in and out over 15 % of the cycle around such frames. A planted
  paw never floats under a stretched leg, and the knee does not snap straight.
- **A loop closes.** A loop is worked out with one cycle before and one after the span it
  writes, so a plant or a fade that crosses the cycle's seam continues across it: the last
  frame of each cycle meets the first of the next, moved on by the travel.
- **IK.** A limb with IK (the standard rig's are made on opening) is moved through its
  target: the target is keyed at the limb's tip as forward kinematics puts it with this
  character's bone lengths (a planted foot's corrected), so the solved limb matches the
  motion; the limb's bones get no rotation keys (svg-bones.md: rotation tracks inside an
  IK chain are ignored). A bone hanging from the end of a chain (a foot, a hand) is keyed
  so it keeps the world angle forward kinematics gave it. When the motion bends a limb the
  other way from its constraint (a wave in the front view), the constraint's bend is
  flipped in the same step, and the chain plays at full IK: its mix goes back to 1, and a
  keyed Mix or Bend (`ikMix`, `ikBend`) gets keys of 1 and the motion's bend at the span's
  start and end in place of its keys inside the span. Both happen under one condition, the
  flip's in Blending below (a replace that takes the limb in full from its start, nothing
  keying its target yet); any other motion (additive, partial weight, a crossfade) writes no
  Mix or Bend keys and leaves the chain's mix, bend and their keys as they are, and its limb
  is solved with them, so the written keys play as they were made (svg-bones.md, Model).
- Written: a rotation track per rig bone outside the IK chains, `y` (and `x`) tracks of
  lifted bones (and of the bone the legs hang from when it comes down), `x` and `y` tracks of the IK targets, and the root's `x` when it travels;
  extra bones (`x-…`) are left alone, except a ball or wheel on the root (section 6, Extra bones
  and other creatures), whose rotation track rolls it with the travel. Keys in the motion's time span on those tracks are
  replaced; samples a straight line between neighbours reproduces within 0.1° or 0.1
  units are dropped, each track on its own values (2026-12-02: a bone whose y moves no
  longer keeps a rotation key per frame; found by the `redundant_keys` check,
  svg-bones.md). Linear easing between the kept keys.
- The whole application is **one undo step**.
- **Earlier motions:** a motion that does not travel stands where the character is: when
  the root has an `x` track, the root is keyed at the base's position (below) at the end of
  the crossfade, or at the start without one. The `x` and `y` tracks of the motion's bones
  that earlier keys moved are written too (at the setup unless this motion lifts the bone),
  so walk, then wave, then sit stays where the walk stopped and does not bob. A ball or wheel
  turns as the base turns it plus the travel the written root adds to the base's (whole turns
  count), so it slows and stops with the root, and one with keys stops where a motion that
  does not travel keys the root. The root's rotation is never written: it plays as the base
  has it, and the body is worked out on it. Keys before and after the motion's span ease into and out of
  its first and last keys as their easing says; a held key the motion ends inside of still
  holds after it.

**Blending** (owner, 2026-12-02; from the comparison of 2D bone editors, item 1). Three
options of the agent's `applyMotion` op (the SVG op catalog, group `bones`; CLI `svg apply`,
MCP `svg_apply`); no new interface, the Motion menu applies a motion as above. Each is baked
into ordinary keyframes at the document's fps, so the file, the sampler and every export are
unchanged and nothing blends at run time. The **base** is what the document plays at each
frame before the motion is written (its tracks sampled, IK solved).

- **`mask`**: the motion writes only some bones: a group the rig file names under `masks`
  (`upperBody`, `lowerBody`; section 6) or a list of bone ids. An IK limb counts as one:
  naming either of its bones takes the limb and its target. Every other track keeps its keys.
  A wave on the upper body over a walk leaves the root, the hips, the legs, the feet and their
  targets exactly as the walk keyed them, so the walk's planted feet still do not slide. A
  leg the mask takes without the root moves from its hip where the body stands (the motion's
  travel and drop left out), so a walk on one leg keeps the foot within reach.
- **Limbs outside the motion's bones**: a leg (a limb whose last bone carries a foot or paw
  that a motion of the rig plants) keeps its target's keys, so its foot stays where the base
  puts it and the IK bends the leg to the moved body. Any other limb (an arm) is re-keyed
  only when a bone it hangs from is written: its bones keep their base angles and its target
  follows its tip, so it hangs from the moved body as it did before.
- **`crossfade`** (ms): over the first N ms after the start the result goes from the base to
  the motion, its weight eased from 0 to 1 (smoothstep). Each bone's rotation goes straight
  between the two angles as their tracks hold them (each continuous; a shorter way chosen per
  frame would flip sides where the two are 180° apart); positions, lifts and a leg's IK target
  (artboard px) go in a straight line too, so a foot moves straight from where the base plants
  it to where the motion does. Any other limb's target follows the tip of its blended bones,
  so a hand swings on its arm's arc. A once motion that ends before the document does also blends back to the base over its last
  N ms (the keys after it play on). N is at most half the motion's span.
- **`additive: true`**: the motion's offsets from its rest pose (the setup pose: its rotations
  and lifts as the library writes them; never its travel) are added to the base, times
  `weight`. Only bones the motion moves get keys (a rotation, `x` or `y` track each). A leg
  keeps its target's keys unless the motion moves the leg's own bones, when the target moves
  by the motion's tip offset from rest; any other limb takes its base angles plus the
  motion's offsets, on the body as moved. Breathing (`idle`) or nodding (`talk`) over a walk
  keeps the walk's feet planted.
- **`weight`** (0 to 1, default 1): in a replace, how far from the base to the motion (with
  a crossfade, at full); in an additive layer, the factor on its offsets.
- The motion's own planted feet and the body's drop are worked out on the motion alone, as
  above, before it is blended. The IK bend flip (above) is applied only to limbs a replace
  takes in full from its start (weight 1, no crossfade) and only when nothing keys the limb's
  target yet: earlier keys were solved with the bend it has, and a flip would change them too
  (the bend holds for the whole document). A pixel asset's clips take no blending
  option.

**Own motions** (pilot, decision 2026-12-31; the drawn subjects). A `parts` asset has bones
of its own, which no shared motion fits, so it carries two or three ready motions in its
metadata, `motions`: `{ "<id>": { duration, loop, keys, spin? } }`, in the format above with
these differences:

```json
"motions": {
  "drive": {
    "duration": 1200,
    "loop": true,
    "keys": [
      { "time": 0, "values": { "body.y": 0 } },
      { "time": 600, "values": { "body.y": -6 } }
    ],
    "spin": { "wheel-front": 1, "wheel-back": 1 }
  }
}
```

- `<bone>` is degrees about the bone's pivot and `<bone>.x`, `<bone>.y` are **viewBox units**
  (a lamp has no leg to measure by); both are carried down the bone tree.
- `<bone>.scaleX`, `<bone>.scaleY` (about the pivot) and `<bone>.opacity` belong to the bone's
  own drawing and are not carried to its children. They rest at 1, everything else at 0: a
  channel a key does not name is at rest.
- `spin`: whole turns per cycle at a steady speed (a wheel, a sail, a propeller), added to the
  bone's own degrees. Only in a loop.
- An id is lower-case words with single hyphens; `duration` is 200–20,000 ms; keys start at 0 and
  rise, in a loop before `duration`, in a once motion up to it.

**A motion in Design, Slides, Website & App and Video** (`packages/artboard/src/media/svg-asset-motion.ts`,
loaded on first use). `movingAsset(svg, motion, size, name)` gives the native asset group of
section 13 with the motion written into it: a Custom motion step (`keyframes`) on each part that
moves, `loop` for a loop, else `auto` once. It is the same for an asset's own motions and for its
rig's, so every rigged figure of the library can walk or wave there, and the result is ordinary
keyframes that the user can edit and every renderer and export plays, but for PowerPoint, which
leaves them out and lists them in its notice.

- The motion is sampled with `motionAt` and `boneMatrices` (`rig/pose.ts`), 48 steps a cycle; a
  part's step holds how far its pivot moved (page px), its turn (the sum down its chain, so whole
  turns count) and its own scale and opacity. Samples a straight line reproduces within 0.25° or
  0.4 px are dropped; at most 64 keyframes.
- A rig motion keeps the lowest planted foot's sole on the ground: the figure goes down or up by
  what its feet are off the setup's, and between plants (a jump, a run's flight) by the value
  between them. Full foot locking and IK stay the SVG Vector editor's.
- A motion that travels plays in place. The insert answers with `travel`, the px/s its planted
  feet move back, so the caller can move the group (or the ground) at that speed and no foot slides.

**Motions of older assets** (decision 2026-12-31). The most common older `parts` assets have
`motions` too, 30 of them, written by hand from their parts and pivots. Only the metadata changed,
so the drawings and the videos made from them stay as they were. An asset gets a motion only when
its parts carry it as drawn: a wheel that turns is round and pivots at its hub.

**The Motion menu** (decision 2026-12-31: people without AI use the motions too). Beside the
swatches of a selected library drawing (section 13, Recolour) the context toolbar of Design,
Slides, Website & App and Video has a **Motion** menu: None, then the drawing's ready motions.

- It is shown when the asset group still holds bone parts with a pivot, its `assetId` is a library
  id, and it has motions: any figure on a standard rig, and a `parts` asset the build knows to
  have `motions` (`GLADOFFICE_SVG_LIBRARY_MOTIONS`, read from the library's index like the packs of
  section 13). So selecting a drawing fetches nothing. A document whose motion category is print
  (motion.md) has no menu, as its Animate panel offers no effects.
- Opening it fetches the drawing's file from the library's bundle and bakes its motions
  (`assetMotions`: `movingAsset` at the size the parts have now); until then a row says that they
  load, and if the file cannot be had, that they could not be loaded (the next opening
  tries again). None works without it. The motions are baked once per opening, never while the
  drawing is dragged or recoloured.
- Picking a motion writes its Custom motion step on each part that moves, and None writes none.
  Both first remove **every** Custom motion step of the parts, so motions never pile up; every
  other effect, the colours, the places and the sizes stay. One undo step.
- The present motion is told from the data, with no new field: the one motion that moves exactly
  the parts that have a Custom motion step, each with its duration and its trigger. Steps edited
  by hand, or two motions that fit, mark no row.
- The rig's motions have translated names; an asset's own are its ids in words (`open-door` is
  "Open door"), English until the library's translations hold them.

Not in the pilot: the SVG Vector editor's Motion menu for an asset's own motions.

Size budget: 300 lines of source without tests and drawings, and 200 for the menu.

**The drawn subjects** (pilot of 30, decision 2026-12-31): people, animals, tools, vehicles, food
and buildings in `flat-cut`, one palette, drawn in code. They are ordinary library assets (CC0-1.0,
tags, search), in the library as batch SUBJECTS1. Their sources are `tools/svg-assets/subjects/`;
a changed one is drawn again with `node tools/svg-assets/subjects/draw.mjs <folder>` and imported
through section 14. Acceptance (`tools/svg-assets/tests/subjects.test.mjs`): `every drawn subject
passes the checker`.

## 11. Opening an asset in the SVG Vector editor

- **Recognised:** an SVG with `<gladoffice:asset>` metadata (section 2) and no editor
  metadata (`<gladoffice:svg>`, svg-editor.md, File format). A file with both opens from
  the editor's metadata; one whose editor metadata is stale is a plain import, as before.
  An asset with a higher major schema opens as plain SVG, without a rig.
  Acceptance (`asset-import.test.ts`): `opens a schema 1 asset with its rig and swatches`,
  `opens a legacy asset and normalises its top view`, and
  `opens a newer major asset as plain SVG`.
- **Parts:** every `<g data-gladoffice-bone="b">` becomes a group node attached to bone
  `b` (`boneId`), named after the bone, in draw order; its shapes are its children, at
  their drawn places. The `data-gladoffice-bone` attribute is not kept; each shape keeps
  `data-gladoffice-swatch`.
- **Bones** come from the metadata, parents first: a standard bone's parent from the rig,
  an extra or `parts` bone's from the metadata. The setup pose: each bone's pivot as its
  `x`, `y` in its parent's space; its direction from the pivot to its end (the pivot of
  the rig's `next` bone, else its `tip`) gives the rotation, and that distance the length.
  A bone with no end (the root) has length 0 and rotation 0. Bone ids and names are the
  metadata's ids.
- A viewBox that does not start at `0 0` (an asset framed in a wider scene) moves the
  bones with the parts, so they stay on them.
- **IK** of the standard rig: for each of the rig's `ik` entries, a two-bone constraint
  (id from the rig) with a zero-length root target bone named as the rig says
  (`foot-l-target`…) at the chain's tip (svg-bones.md, Add IK). Bend: a limb drawn
  straight (within about 1°) takes the rig's bend (`knee-forward` is the editor's `bend`
  −1 and `elbow-back` +1, for a side view facing right); a limb drawn bent keeps the bend
  it is drawn with, so opening an asset moves nothing.
- **Kept in the project model** (optional fields saved in the editor's metadata):
  `swatches` (the metadata's swatches,
  for the swatch panel) and `asset` (`id`, `rig`, `view`, and the asset's own pose
  values), which the Motion menu reads. The asset's `name` becomes the document's name.
  The `<gladoffice:asset>` metadata itself is not kept in the drawing; saving writes the
  editor's own file.
- **Motion menu:** in the Bones panel, beside Delete bone, a **Motion** button (tooltip
  "Motion: animate the character from the playhead") opens a menu of the rig's motions
  for the asset's view (section 10), shown only when the document has a standard rig and
  `asset` says which. Choosing one applies it at the playhead as one undo step and shows
  Animate mode. Nothing else in the UI is new.

## 12. Swatch panel (SVG Vector editor)

- A document with swatches (an opened asset, section 7; the project model's optional
  `swatches`, saved in the editor's metadata) shows a **Swatches** tab after Properties,
  Layers and Bones in the inspector's tab strip. A document without swatches has no such
  tab (an open Swatches tab falls back to Properties when the document loses its swatches);
  nothing else in the editor changes.
- The tab lists each swatch as a row: a chip of its base colour, its id (the role name, as
  written, not translated), and a smaller chip per tone. Clicking a chip opens the editor's
  existing colour picker for it (solid colours only; swatch colours are opaque `#rrggbb`, so
  the picker's opacity is ignored). The chips are the picker's own trigger in a compact form
  (the chip without the value text); its tooltip names the swatch or tone (`skin`,
  `skin.shade`).
- **What names a swatch:** an element's `data-gladoffice-swatch` (kept in its `attrs`)
  names the colour of its solid fill and of its solid stroke when they show that colour
  (compared without case). A stroke of such an element that shows the `outline` swatch's
  colour names `outline` (section 1: an element with a fill and a stroke names the fill's
  swatch, and its stroke is the outline). A gradient stop names its own swatch: the model's
  gradient stop has an optional `swatch` (the reference), read from and written as
  `data-gladoffice-swatch` on `<stop>`. A colour keyframe (`fillColor`, `strokeColor`) of
  an element that names a swatch follows it while it shows that colour.
- **Changing a base colour** recolours every element whose `data-gladoffice-swatch` names
  the swatch or one of its tones: the base takes the new colour, each tone the colour
  `recolourSwatch` (`@gladoffice/ui/swatches`) gives it (section 3), and every fill, stroke,
  gradient stop and colour keyframe that names them changes with it. **Changing a tone** sets
  that tone only, and the uses that name it. Each change is one undo step; a drag in the
  picker is one step when released (the picker's merge key, as for every colour in the
  editor).
- A colour set by hand on an element (Properties) keeps its swatch reference only while it
  equals the swatch's colour; setting another colour on the paint that follows the
  reference removes the element's `data-gladoffice-swatch`, so later swatch changes leave it
  alone. A gradient stop set to another colour loses its own `swatch`.
- Saved files keep the swatches and the references; the animated export and every other
  export draw the colours, as they do today.

## 13. Native insert (Design, Slides, Website & App, Video)

The shell's SVG asset library (`#/svg-lib`) chooses where an asset goes with its
mode dropdown (owner decision, 2026-12-03; libraries.md, 3): New file (a new SVG Vector tab,
or an empty one it was opened from), or Insert into an open SVG Vector, Design, Slides,
Website & App or Video tab, as below there and as the Assets button in the SVG Vector editor.

- An asset in this format (it has `<gladoffice:asset>` metadata) chosen from the SVG assets
  source, or dropped or uploaded as a file, is inserted as **native elements**, not as one
  SVG picture: one group element named after the asset, holding one group per bone group
  of the file, in the file's draw order, each named after its bone (`thigh-r`); inside, one
  freeform shape (`ShapeElement` with `path`, the outline in its own box, `fillRule` kept)
  per SVG shape, with its fill (solid, or a linear gradient approximated in the shape's box:
  angle from the gradient line, stops and opacities kept), stroke, stroke width (scaled
  with the asset), caps and joins, and opacity. Circles, ellipses, rects, lines, polygons
  and polylines become paths. A `none` rig asset is one group of shapes.
  - Painted shapes outside any bone group (a `parts` or `none` asset) sit directly in the
    asset group, in draw order; a plain `<g>` inside a bone group is flattened, its paint
    inherited. Every group's box is the tight box of what it holds; the asset is scaled
    uniformly, its viewBox width becoming the width a picture of it would get.
  - `fill-opacity`, `stroke-opacity` and `stop-opacity` become the alpha of the colour
    (`#rrggbbaa`); `opacity` is the element's opacity. A `stroke-dasharray` makes the
    stroke dashed. A stroke painted with a gradient takes the gradient's first stop.
- Placed as a picture would be: into the selected empty placeholder (the asset fitted
  inside its box and centred; the group takes the placeholder's place in the stacking
  order), else centred on the visible page at the source's width; a drop on the canvas
  goes where it is dropped, or into the empty placeholder under the pointer. The whole
  insert is one undo step and selects the asset group; it stays a step of its own when
  something is dragged while the file is read (`an asset that comes in while something is
dragged is an undo step of its own`). An uploaded asset file is kept in
  Uploads as every picture is, and clicking it inserts it natively. The SVG assets that
  are the SVG Vector editor's own files (the current samples, without the metadata) are
  still placed as SVG pictures, as today (svg-editor.md, SVG assets); so is the AI's
  `svg_asset_insert`, for now, the CLI's and MCP's into a `.glad` too (ai.md, Outside
  agents, Library SVG assets), unless it is given a `motion`, which needs the parts.
- **Recolour:** every shape keeps its swatch references (`swatch`: `{ fill, stroke, stops }`,
  each a reference as `data-gladoffice-swatch` writes it, `primary` or `primary.shade`;
  `stops` one per gradient stop), and the asset group keeps the asset's swatches
  (`assetSwatches`, section 3). With the asset group (or anything inside it) selected, the
  context toolbar (the design editor's properties bar) shows the swatches as in the SVG
  Vector editor's Swatches tab (section 12): per swatch a chip of its base colour and a
  smaller chip per tone, each titled with its reference, opening the editor's existing
  colour picker, and after them the Motion menu (section 10). Changing a base recolours its
  tones with the same `recolourSwatch`
  (`@gladoffice/ui/swatches`), and every fill, stroke and gradient stop of that group that
  names the swatch or a tone changes with it (its alpha kept), one undo step (a drag in
  the picker is one step). Changing a tone sets that tone only. A shape whose fill or
  stroke is changed by hand (an edit that marks it as the user's own, `utils/custom.ts`)
  drops that reference, as in section 12.
- **Per-part motion:** each part group keeps its bone's pivot (`pivot`: `[x, y]` in % of
  the group's own box, normally 0–100), and a Custom motion step on a part turns it about
  that pivot: a `keyframes` step on a group with a `pivot` and no `params.origin` is
  computed with `origin` at the pivot (the effect context, so every renderer plays it).
  The asset group keeps the rig (`assetRig`: `{ id, bones }`, each bone's `parent`, `pivot`
  and `end` in % of the asset group's box; `end` is the pivot of the rig's `next` bone,
  else the bone's own `tip`), so the motion library (section 6 and section 10) can
  be applied there as keyframes per part, the chain baked by forward kinematics (section 10,
  A motion in Design, Slides, Website & App and Video).
- **Provenance** (owner, 2026-11-18): the asset group records where it came from, so a
  fixed or redrawn asset can be traced to the documents and templates that use it.
  `assetId` is the library id from the file's metadata (`animals-fox-rounded-cartoon`),
  written by the converter, so an asset dropped or uploaded as a file carries it too.
  `assetPack` is the library pack the asset was read from (`svg-library-20261117s-06`), set
  only when it is chosen from the SVG assets source: the build reads `packs.json` (the pack
  each library bundle is pinned to) into `GLADOFFICE_SVG_LIBRARY_PACKS`, a map from bundle
  (`animals--rounded-cartoon`) to pack, and the source gives each library asset its
  bundle's pack (`SvgAsset.pack`); a checkout or test without it records no pack. A sample
  (the SVG Vector editor's own files, placed as a picture) records `assetId` (its sample id)
  on the picture and no `assetPack`. Setting a picture's source anew drops both. Both are
  plain element fields: they survive save and reopen (`.glad`), undo, copy and paste and
  duplication like any other field, and every export ignores them. A template generator
  that inserts through the converter gets `assetId` for free; `tools/svg-assets/usage.mjs`
  lists the templates that use an id (section 14, Where an asset is used).
- The converter (`packages/artboard/src/media/svg-asset-native.ts`) is pure (no DOM): it
  parses the asset's markup with its own small reader of the format of sections 1–2 (the
  checker's `tools/svg-assets/lib` stays a tool; the standard rigs' parents and `next`
  bones are a short table in the converter, matching `tools/svg-assets/rigs`) and builds
  the elements. It needs nothing outside artboard but `@gladoffice/ui/swatches`, so it is
  no host capability: it is a lazy module in the SVG assets source's chunk
  (`media/svgAssets.ts`), loaded when that source opens or when a dropped or uploaded SVG
  carries the asset metadata, never in a first open. The toolbar's swatch controls and the
  recolour rule load with that module too, when the selection is (or is in) an asset group;
  the toolbar itself only checks the selection (`utils/assetGroup.ts`, no imports).
- Every export draws the elements as it draws shapes and groups today. PowerPoint gets one
  freeform per shape, in draw order, with its colours, gradient and alpha, in groups as here
  (pptx-mapping.md, Groups).
- **Pieces of one path** (2026-11-22): every renderer fills a shape's path as SVG does
  (`nonzero` unless `fillRule` is `evenodd`), so where two pieces of one path overlap and
  run in opposite directions the overlap is a hole. The converter keeps one shape per SVG
  shape, so an inserted asset draws exactly as in the SVG Vector editor. A template
  generator that joins several shapes of one style into one path must turn each joined
  shape (all its pieces) to run the way the first one runs, or a bun ellipse and the hair
  it overlaps leave a hole. Templates joined without that are repaired with `bun
packages/templates/tools/fix-winding.ts [--write] [ids]`: a piece of a filled `nonzero`
  path that lies inside no other piece and overlaps another such piece runs the way the
  largest piece of its overlapping group runs (`unitedWinding`,
  `packages/artboard/src/utils/winding.ts`); a piece inside another turns with it, so a
  ring stays a ring. The repair is a heuristic for joined shapes, not a rule for every
  path: one SVG path may cut a notch through its own edge on purpose (the monstera leaf's
  splits), so the tool runs on the templates it names (or all of them, reviewed with
  before and after frames), never inside a renderer or on insert.
- **Templates refuse such joins** (owner, 2026-11-22). The generators live outside the
  repository, so the catalogue does not rely on anyone remembering the tool: a template
  fails validation when `unitedWinding` would change any of its filled paths, with a
  message that names the shape (and its asset) and the fix, `bun tools/fix-winding.ts
--write <id>` (the per-template test in `packages/templates/src/templates.test.ts`, push
  tier; `node scripts/validate.mjs`, which runs `bun tools/fix-winding.ts --check`). A
  delivery import repairs them itself: its `winding` step runs `fix-winding.ts --write` on
  the new and relaid templates after `ids` and before `validate` (`IMPORT.md`). A shape cut
  on purpose by an opposite piece that overlaps (not one inside another, which stays a
  hole) is drawn with `fillRule: "evenodd"` or as separate shapes. `unitedWinding` skips a
  path whose pieces all run one way and compares two pieces point by point only when their
  boxes meet, so the whole catalogue is checked in seconds. Acceptance: `the validator
rejects a shape whose joined pieces cancel, naming the shape and the fix`, `a delivery
import repairs the joined shapes before it validates`
  (`packages/templates/src/fix-winding.test.ts`), `a path of thousands of separate pieces
is checked in well under a second` (`packages/artboard/src/utils/winding.test.ts`).
- **Hair over the face** (owner, 2026-11-22). A generator that joins every shape of one
  style of a still figure into one path puts that path where the style first appears, so a
  colour used low in the figure pulls the head's pieces of that colour down with it: the
  grandmother's near shoe is hair grey, so her hair went under her face and she looked bald
  (`video-flu-jabs-are-in-g35250`, `d-gm0`). Joins keep the asset's paint order
  (figure round, owner, 2026-11-22): a shape joins the latest earlier shape of its paint
  only when nothing painted after that shape overlaps it (their boxes, strokes included),
  else it starts a new shape where it is. A paint whose overlaps show is layered: below
  full opacity, a fill or stroke with alpha (`#rrggbbaa`, `rgba`, `hsla`, `transparent`), a
  blend mode, the even-odd rule, or a stroke of another colour than its fill; a shape of a
  layered paint joins only when its box overlaps no piece it would join, so two half-opaque
  shapes keep their darker overlap. Every element that is not a joinable shape keeps
  its place (`mergeAllByStyle`, `packages/templates/tools/lib/merge-by-style.mjs`, plain
  JavaScript without imports, which the video generators outside the repository use as it
  is). Acceptance: `a style is never joined across a shape painted between its pieces that
covers one of them`, `pieces of one style join when nothing painted between them covers
the later one`, `a shape that cannot join keeps its place, as does every element that is
not a shape`, `overlapping pieces of a layered paint never join, apart ones do`
  (`packages/templates/tools/lib/merge-by-style.test.mjs`).
- **Figures as the library draws them** (figure round, owner, 2026-11-22; it replaces the
  hair-over-the-face check of the same day, which tested hair against skin only). Every
  library asset group of a template is drawn at rest (motion left out) and compared, pixel
  by pixel, with the asset as the converter inserts it (`figureReports`, `figureProblems`,
  `packages/templates/tools/figure-check.ts`, with a small rasteriser of its own in
  `tools/lib/figure-raster.ts`: no browser, so the per-template test runs it). A part hidden
  at rest (opacity 0: a sprite's other frames, shown in turn by its motion) is left out:
  - **Matching.** Each piece (subpath) of the figure is matched to an asset piece by its box
    in the figure's units, the asset placed by a least-squares fit of the rig's pivots (a
    cropped or resized figure), within 2 % of the figure's height; a piece in a bone group
    looks first among the asset's pieces of the same bone (a side view's near and far arms
    hang in one box: the Larkmoor student's near arm was matched to the far one, so the
    check refused her and `--write` put her near arm and hand behind her body); among
    pieces of nearly the same box, the one whose asset paint the figure mostly paints like
    this piece wins (a recoloured figure). A figure with a piece that matches nothing (another version of
    the asset, a redrawn or recut figure) is reported with the number of such pieces and
    not compared further.
  - **Layer order** (refused). The figure is drawn twice into a grid of 200 pixels on its
    longer side, sampling each pixel's centre with each shape's fill rule and stroke width:
    in its own paint order, and with its pieces in the asset's paint order (each piece
    keeping its shape's paint, neighbouring pieces of one shape painted together with its
    fill rule, so a ring keeps its hole). Every pixel where another paint shows is out of
    order; 12 or more such pixels refuse the figure, naming the shape painted under and the
    shape over it with most pixels. The flu-jabs grandmother's hair under her face and her
    cardigan's lapels under the cardigan, a shop's window glass under its frames and a
    pine tree's tiers in the wrong order are all this.
  - **Shape** (reported, not refused): the share of the figure's silhouette outside the
    asset's (a moved, stretched or extra shape), and the share of the asset's silhouette
    the figure leaves out (often on purpose: a shop's door drawn on its own to swing).
  - `bun tools/figure-check.ts --report <file.json> [ids]` writes every figure's report,
    ranked by pixels out of order; `--check [ids]` prints the refusals (the validator runs
    it); `--write [ids]` puts each refused figure back in its asset's order: its shapes are
    cut into their pieces, sorted into the asset's order and joined again with
    `mergeAllByStyle`, each joined shape's winding united (`unitedWinding`, as above), so
    every piece keeps its coordinates and paint; the first shape cut from an old shape
    keeps its id, the others take `<id>-2`, `<id>-3`. A fix that does not lower the count
    is not written. A turned or flipped shape and a group move whole, where their first
    piece belongs.
  - A figure whose order differs from the asset's on purpose (a lit bulb's glow over its
    socket, a phone's sample screen covered for the template's own app) is listed with the
    reason in `packages/templates/tools/figure-accepted.json` (template id, group id) and not
    refused.
  - The check needs the asset library (`apps/svg/library`, git-ignored; `bun run
assets:fetch`), so the per-template test and `node scripts/validate.mjs` run it where
    the library is and skip it where it is not. The templates whose figures are being
    re-cast (SW2) are listed in `packages/templates/tools/lib/figure-pending.mjs`
    (`FIGURE_PENDING`): their hits are reported and neither refused nor changed until the
    fixed versions are imported; remove an id when its re-cast lands.
  - Acceptance: `the validator rejects a figure painted out of its asset order, naming the
shape under and the shape over it`, `a figure in the asset's order passes, flat or in
its bone groups`, `a figure that does not match the asset is not checked, and nothing
is without the library`, `a side view's near and far limbs, which share a box, are
matched bone by bone`, `the fix puts the figure back in its asset's order and keeps
every piece where it was`, `a part left out on purpose is reported as missing, not as a
shape difference` (`packages/templates/src/figure-check.test.ts`).
- **Limbs in motion** (figure round, owner, 2026-11-22; the original animations bent arms
  wrongly in flu-jabs, match-day, its-ok-to-talk, sam-turns-50, welcome-to-day-one and
  year-end-thank-you). `bun tools/arm-scan.ts --report <file.json> [ids]`
  (`packages/templates/tools/arm-scan.ts`) samples every animated humanoid library figure
  (its bone groups' keyframes, each turning about its pivot) 48 times across its run and at
  every keyframe, in the figure's own units (a `side` view faces +x there, whatever mirrors
  it outside), and reports, ranked by how far past its threshold each hit is:
  - `backwards`: in a side view, an elbow or knee bent more than 15 degrees past straight
    the wrong way (an elbow folds the hand forward, a knee the foot back), measured between
    the bones' pivot-to-end lines;
  - `gap`: a joint pulled apart, the child bone's pivot more than 3 % of the figure's height
    away from where its parent carries it (a stretched limb; on an `x-` bone, a hand off
    what it holds);
  - `prop-tilt`: a held prop (an `x-` bone whose parent is a hand) turned more than 35
    degrees from its rest;
  - `shrunk`: a hand drawn below 0.85 of its size; `hidden`: the near hand of a side view
    (either hand of another view), which the asset shows, less than a quarter visible for
    at least a tenth of the run (looked at on the 48 even samples);
  - `split`: a bone the asset draws in several groups (a shin and its sock, a chest and
    its stripes) whose groups move more than 3 % of the figure's height apart (owner,
    2026-11-23: in `video-club-awards-night-g35324` the soccer player's sock and boot kicked
    while the bare shin and the sock's white band under it stayed, so the leg looked
    misplaced and the two socks different; the generator keyed only one group per bone);
  - `clipped`: a hand more than 3 % of the figure's height past the sides or top of its
    layer's `inset` clip (owner, 2026-11-23: in `video-happy-thanksgiving-dinner-g35360`
    the near-arm layers, cut at the table top by an inset, also ended at the figure's narrow
    box, so the child's arm reaching for the bowl vanished and the darker far arm showed in
    its place, an elbow that looked colour-inverted; such a cut is a `polygon` open to the
    sides and top, -100 % to 200 %, its bottom on the table top);
  - `jump`: neighbouring keyframes of one bone turning it by more than 60 degrees.
    The scan refuses nothing: a cane swings, a box tilts as it is lifted, and the owner
    judges the hits on the review page. One fix is mechanical: `--write` keeps a held prop
    that hangs or holds something (an `x-` bone named `tote`, `bag`, `sack`, `cup`, `mug`,
    `glass`, `tray`, `bucket` or `lantern`) upright as the hand turns, its keyframes' turns
    set to 0 (`uprightProps`): it turns about its grip, which its moves still carry, so it
    stays in the hand. A second is too: `--write` gives a split bone's still groups the
    motion of its moving ones, turning about the same point (`joinSplitBones`). `--rejoin`
    with template ids re-joins the pulled-apart limbs of those templates' figures
    (`rejoinLimbs`): each child bone, parents first, keeps its turns and scale (exactly as
    written at its own keyframes, as sampled at new ones; only the new moves are rounded) and gets the
    moves that put its pivot where its parent carries it, at its own keyframes, its parent's
    and in-betweens wherever either turns more than 30 degrees (finer, up to 64 keyframes,
    until the joint holds between them; those pieces play linear), so a swimmer's stroke keeps
    the forearm on the elbow all the way round. Acceptance: `an elbow folded the wrong way is bent backwards`, `a
forearm moved off its elbow is a joint pulled apart`, `neighbouring keyframes that turn a
bone by more than 60 degrees are a jump`, `a natural motion is left alone`, `a held tote
or cup is kept upright as the hand turns, and a phone turns with it`, `a bone drawn in
two groups that move apart is split, and joining them mends it`, `a forearm pulled off a
swinging upper arm is joined again along the swing`, `a hand reaching past the sides of
its layer's inset clip is clipped; a polygon clip open to the sides is not`, `a re-joined
limb keeps its own turns and scale exactly; only the new moves are rounded`
    (`packages/templates/src/arm-scan.test.ts`).
- **Standing on the ground** (figure round, owner, 2026-11-22: people and furniture looked
  as if they floated, as in `video-what-one-home-throws-away-g35347` scene 1). Every
  library figure that stands (`people`; `animals` with a size class; `vehicles` of the
  classes `car`, `bus`, `van`, `bicycle`, `train`; `objects` and `nature` of the classes
  `chair`, `sofa`, `table`, `storage`, `street-furniture`, `lamp-floor`, `tool-large`,
  `furniture-low`, `appliance`, `bin`, `chest`, `potted-plant`; never a `pixel` sprite)
  gets a soft contact shadow (`addContacts`, `packages/templates/tools/ground-contact.ts`):
  - Two flat ellipses under the lowest edge of the figure, centred on its footprint (the
    width of what it draws in its lowest 3 %, at least 30 % of its width): an outer one 115 %
    of the footprint wide at 12 % opacity and a core 70 % wide at 16 %, each 13 % as high as
    it is wide, their middles a little above the lowest edge (variant A of three the owner's
    review page compared, 2026-11-22: a soft contact without a visible edge; one flat ellipse
    showed a band, three faint layers disappeared on light floors).
  - A figure whose feet are off the page as it rests (a crowd cut off at the bottom) gets
    nothing: there is nothing to ground, and the validator refuses an element entirely off
    the page. The shadows' colours join the template's palette (`node
tools/complete-palettes.mjs`).
  - Its colour is the surface under the feet darkened (the colour × 0.45): the topmost
    shape or library figure painted before the figure at the middle of its lowest edge, else
    the page's background. Document content, never a chrome token.
  - It is placed just before the figure in the figure's parent, so whatever carries the
    figure (a walk, a camera) carries the shadow; the figure's own motion is copied without
    its vertical moves and turns, so the shadow follows sideways and stays on the ground
    when the figure jumps. Its ids are the figure's with `-cs`, `-cs2`; a second run adds
    nothing, and a figure any of whose new ids the template already uses gets none. The
    writer puts in exactly the elements this run created (by identity, not by id) and
    refuses to write a template whose ids are then not unique.
  - A figure with nothing under its feet but the page gets a floor line: a bar 0.3 % of the
    page high, the background darkened (× 0.8), three page widths long at the feet, in the
    scene-wide group that carries the figure (the camera), under the figure and its shadow
    (id: the figure's with `-floor-line`).
  - `bun tools/ground-contact.ts [--write] [--report <file.json>] [ids]`; the templates
    being re-cast (`FIGURE_PENDING`) are reported, not changed. A generated video template
    gets its shadows the same way, by `--write` on the template once it is written.
  - Acceptance: `a standing figure gets a soft contact shadow under its feet, the floor
darkened, just before it`, `the shadow follows the figure sideways and stays on the
ground when it jumps`, `a figure with nothing under its feet gets a floor line across
the scene`, `a figure that does not stand gets nothing, and a second run adds nothing`,
    `a figure whose shadow ids are taken gets none, and the writer never copies an existing
element`, `the writer inserts exactly the added shadows`
    (`packages/templates/src/ground-contact.test.ts`).

## 14. Import into the library (owner, 2026-11-17)

The approved assets (P1, P2, the redraws and later batches) become part of the SVG assets
source that the SVG Vector editor and Design, Slides, Website & App, Video and Docs already
open (svg-editor.md, SVG assets). Video templates from batch 6 on use them.

- **Approval first.** Only assets the owner approved, listed in an approval file (one id
  per line), are imported. Each must pass the checker with no errors.
- **The library folder** `apps/svg/library/` (git-ignored as a whole, like the template
  pictures' folder; its content is the release pack group `svg-library`, fetched by
  `bun run assets:fetch` like the template pictures, architecture.md, Large files outside
  git; required: its packs are published and a build refuses without them):
  `bundles/<category>--<style>.json`, `index.json` and `translations/<lang>.json` plus
  `translations/pending.json`. Nothing else: no file per asset and no thumbnails (owner,
  2026-11-17), so the folder holds at most 7 × 10 bundles (the six styles and the four set
  styles, section 4), the pixel style's 8 (section 15), the index and the 21 translation
  files (100 files), however many assets it has; the template site's file cap
  (`tools/check-web-build.mjs`) never grows with the library.
- **A bundle** holds one category's assets in one style: `{ "version": 1, "assets": {
"<id>": "<the SVG text>" } }`, ids in code-point order, each text the asset as approved,
  byte for byte (UTF-8). A category and style with no asset has no bundle. An asset's id
  never changes when it moves into a bundle: video templates and the coverage tests name
  assets by id.
- **`index.json`**: `{ "format": "glad-svg-library", "schema": 1, "license": "CC0-1.0", "assets": [ … ] }`.
  The gallery uses a schema 1 index and falls back to the samples when it cannot read the index.
  The assets are sorted by category, then style, then id (each in code-point order).
  An entry is read from the file's metadata, in this order:
  `id`, `name`, `tags`, `category`, `style`, `view`, `rig`, `author`, `size`, `width`,
  `height` (the viewBox), `swatches` (their count), `colours`, `poses` (the shipped pose ids),
  `motions` (a `parts` asset's own ready motions, section 10; only when it has some) and
  `batch` (P1, P2, …). No other field.
  **`colours`** (owner decision, 2026-12-04, for the library's Color filter, gallery-frame.md):
  the drawing's main colours as a number, one bit per colour name in the order of
  `COLOUR_NAMES` (`@gladoffice/platform/picture-colours.mjs`: red is 1, orange 2, … grey
  2048), as the image library's index keeps a picture's colours (IMAGES.md §12). It is
  computed from the drawing when the index is built (`assetColours`,
  `tools/svg-assets/lib/colours.mjs`): every filled shape's area (each subpath's shoelace
  area, whichever way it is drawn, its points sampled as the checker samples them; every
  subpath counts whole, a ring's hole as paint too: for a contains-this-colour filter
  over-counting is harmless and a missed colour is not (Codex review r2); after its own and its groups'
  `fill`, `opacity` and `fill-opacity`; a stroke counts its length times its width) is
  added to its paint's colour name, named by the image library's own rule (`colourName`,
  the same module, never a copy); gradients count their stops evenly. A name with at least
  12 % of the painted area is a main colour, at most four, the largest first; a drawing
  with no such name keeps its largest. A number keeps the index small (measured 2026-12-05 on 6,060 assets: 22 bytes an
  asset as written, +135 KB or 4 % of `index.json`; +21 KB gzip, +14 KB Brotli). An index without the field (an older pack) is read as no colours: such an asset
  matches only Any color. `node tools/svg-assets/import.mjs --reindex` rebuilds
  `index.json` from the bundles alone (no approval file), keeping every batch (`--out` names
  the folder and takes no option as its value, `--dry-run` writes nothing, any other argument
  is refused, an option value read in the order given); it refuses, and writes nothing, unless both `index.json` and `bundles/` are
  there and hold the same assets (each bundle key its SVG's own id, each index id once; when the files are there but disagree the message names the stale index and `node tools/packs/packs.mjs fetch --replace --only svg-library`) (a library not fetched, or not fully: an empty index written
  there would survive the next fetch), so no entry and no batch is ever dropped. The local
  index is the pinned one (its digest matches `packs.json`) and every entry carries the field
  (`apps/svg/src/samples.test.ts`, `every entry of the pinned library index has its colours`). The batch is the one an asset was first imported
  with: an asset already in the index keeps its batch when a fixed or redrawn file replaces
  it; an asset in a bundle the index does not know has `batch: null`.
  Acceptance (`samples.test.ts`): `loads the library index with format and schema` and
  `keeps the samples available when the library index has a newer major`; (`tools/svg-assets/tests/colours.test.mjs`)
  `a drawing's main colours are its largest painted areas, named as the image library names
a colour`, `a group's fill and opacity reach its shapes`, `a path's subpaths each count their
whole area, whichever way they are drawn`, `a reindex refuses a library whose index and
bundles are not both there and the same assets, and changes nothing`, `the reindex command takes --out and --dry-run and
refuses other arguments`, `a reindex adds the colours and keeps every batch`.
  The forest trail snow lip carries the tag "cross-country" in its SVG metadata and index.
  Acceptance (`samples.test.ts`): `search finds the forest trail snow lip by cross-country`.
  Acceptance (`apps/web/tests/template-site.test.ts`):
  `writes the svg library beside the svg samples`.
- **The import tool** `node tools/svg-assets/import.mjs --approved <file> --from <folder>…
--batch <P2> [--out apps/svg/library] [--dry-run]`: the approval file holds one id per line
  (blank lines and lines starting with `#` are skipped); `--from` may be given several
  times. For each approved id, it finds `<id>.svg` in the folders and their subfolders (the
  last folder wins, so a fixed or redrawn file overrides the delivery), runs the checker
  (refuses an asset with errors and prints each error's rule and message), then puts the
  file's text unchanged into its category and style's bundle, beside the assets already
  there (incremental: a new batch adds to the existing bundles; a redraw replaces its text,
  and leaves any other bundle it was in); an id found in no folder is refused too. An asset
  whose bundle already holds the same text is left as it is. It then rebuilds `index.json`
  from every asset in the bundles, and, when an asset is new or its name or tags
  changed, puts every translated language on `translations/pending.json` (`{ "pending":
[ … ] }`, languages, as the samples' list; `translate.mjs merge` takes a language off
  once it is complete). Files it would not change are not written, so running it twice changes
  nothing. Exit code 1 when an approved id was refused, else 0. A dry run (`--dry-run`)
  prints what it would do and writes nothing. Like `--reindex`, it refuses, and writes
  nothing, unless `index.json` and `bundles/` are both there and hold the same assets; only a
  new `--out` folder may start with neither. Delivered files are data: the tool parses
  them and never runs anything from their folders. Acceptance (`import.test.mjs`):
  `an import into a library that is not all there is refused and changes nothing`.
- **Provenance of the set styles** (owner, 2026-11-21). An asset of a set style (section 4)
  is re-cut from another artist's CC0 drawing, so the import records where it came from.
  `--provenance <file>` (may be given several times; the last record of an id wins) reads a
  delivery's `provenance.json`: `{ "<id>": { "set", "source_files", "licence", "author",
"source_url", "changes" } }`. An approved asset of a set style is refused (`[provenance]`)
  when its record is missing, names another set than its style's (`SET_STYLES[style].source`),
  has a licence other than `CC0-1.0`, no source file, or a `source_url` that is not `https:`.
  A dry run writes neither file below; a real one writes them only when a record is new or
  changed. Every import of a set-style batch is one command, documented in
  `tools/svg-assets/README.md` (the gate run before it, the import, the pack). It writes:
  - `apps/svg/library-provenance.json` (in git, beside `apps/svg/pixel-sources/`; the
    library folder is a pack): `{ "version": 1, "assets": { "<id>": { "style", "set",
"author", "licence", "url", "files", "batch", "changes" } } }`, ids in code-point order;
    `set` and `author` are the style's (`SET_STYLES`), the rest the record's, `batch` the
    batch the asset was first imported with;
  - the list between `<!-- svg-set-styles:start -->` and `<!-- svg-set-styles:end -->` in
    `ASSET-MODIFICATIONS.md` (SVG asset library), one line per asset of that file:
    `` `<id>` (<batch>): <set> by <author> (<url>, CC0-1.0), `<files>`; re-cut and rigged for
GladOffice. ``, with `, coloured with its official palette` before the full stop for a
    style whose set is coloured from its palette (Open Peeps).
- **Ids of the set styles** (coordinator rule, 2026-11-21, from RG2-D01 on, every later
  batch). A delivered id whose subject has a word that is only digits (a source number:
  `people-standing-02-humaaans`, `people-peep-sitting-07-open-peeps`) is renamed on import to
  `<category>-<slug>-<style>`, the slug made from the asset's own `name`: lower case, runs of
  anything but `a`–`z` and `0`–`9` as one `-`, the words `a`, `an` and `the` left out ("Man in a
  navy turtleneck" → `people-man-in-navy-turtleneck-humaaans`). A delivered id without a
  number word stays as it is. The import changes only the id in the file's metadata (its one
  `"id":"<delivered>"`), so the rest of the text stays byte for byte, and checks the renamed
  file. The approval file and the delivery's provenance record name the delivered id; the
  provenance entry keeps it as `delivered`, and the asset's line in ASSET-MODIFICATIONS.md
  says `delivered as` it. The import refuses the asset (`[id]`) when the new id is over 64
  characters, when two approved assets get the same id, or when the id is a library asset's
  that came under another delivered id; a redraw delivered under the same numbered id
  replaces its renamed asset.
- **Names of the set styles** (coordinator rule, 2026-11-21, every batch, the assets already
  imported included): a delivered name is put in the sentence case of section 2 on import.
  The first word keeps its capital; every later word is lower-cased unless it is a proper
  noun or an abbreviation: a word with a capital after its first letter (`DJ`, `iPhone`), a
  single capital before a hyphen (`T-shirt`, `X-ray`), or a word of the import's list
  (`PROPER_NOUNS`: the sets' names and the names of peoples, faiths and holidays, `Sikh`,
  `Viking`, `Christmas`…; add to it when a batch needs one). "Person in a Red Turtleneck"
  becomes "Person in a red turtleneck". Only the metadata's `"name"` changes, so a renamed
  set-style file differs from the delivery in its `id` and `name` alone.
- **Tags of the covid-19 figures** (owner decision, 2026-11-22): an `open-peeps` asset whose
  provenance names a source file under `Templates/covid-19/` gets the tags `mask` and `medical`
  on import, each added at the end when the delivered tags lack it; the asset is refused
  (`[tags]`) when that makes more than 8 tags. Only the metadata's `"tags"` changes.
- **Waivers** (owner decision, 2026-11-22, first for RG2-D03c's `mask-standing-5`): the owner
  may accept one asset with named checker diagnostics; the rule itself never loosens.
  `apps/svg/library-waivers.json` (in git, beside the provenance; `--waivers <file>` names
  another) holds `{ "version": 1, "assets": { "<delivered id>": { "decision", "reason",
"waive": [ { "rule", "match" } ] } } }`: `decision` says who decided and when, `reason` why.
  On import, a diagnostic of that asset (error or warning) whose `rule` is an entry's rule and
  whose message contains its `match` is waived: it neither refuses the asset nor counts as a
  warning, and the import logs it (`waived <id> [rule]: message (decision)`). Every other
  diagnostic counts as before, and an entry that matches nothing is logged as unused. The file
  names the delivered id, as the approval file does; the asset's library id is in its
  provenance (`delivered`). Current waivers: `people-peep-mask-standing-5-open-peeps` (owner,
  2026-11-22: the hand-on-hip pose keeps its near arm and hand out of the "hands down" setup
  range, `[setup]` upper-arm-r and hand-r, and the knee's ink ring stays, `[hem-on-joint]`
  shin-r) and `people-peep-sitting-15-open-peeps` (RG2-D03e, owner, 2026-11-23:
  `[size]`, 41,899 B against the 40,960 B warning line, under the 81,920 B limit; the restored
  palette adds 7 colour patches and 3 swatches, and the bone groups stay separate for the
  converter).
- **Parts libraries** (RG2-D04's `parts/`, 86 atoms of the Kenney Shape mascots): not imported;
  the import takes complete assets only, and a parts library waits for a spec decision.
- **Credits** (owner, 2026-11-21): the sets are credited on the Licences & credits page
  (site-pages.md, Licences page), in `ASSET-MODIFICATIONS.md` (above) and in
  `apps/svg/library-provenance.json`, with the words "re-cut and rigged for GladOffice" (and,
  for Open Peeps, "coloured with its official palette"). CC0 does not require it.
- **Translations**: names and tags in the 19 translated interface languages, exactly as the
  samples' (svg-editor.md, Samples (d): `names` by id, `source` hashes, `tags` by English
  tag); zh-TW generated from zh by `tools/zh-tw.mjs`, never translated. The translators are
  Codex `gpt-6.1-sol` at xhigh effort (Sonnet only if Codex refuses), through the model
  library's tool (`node tools/model-library/translate.mjs export <batches> | merge <batches>
| check` with `--svg-library`, or `--svg-library=<library folder>` for a folder other than
  `apps/svg/library/`), with the same rules, batches and checks as `--samples`: a name's
  `category` is the asset's category, the rules speak of "an SVG asset". `check` fails when
  the library has no `index.json`. zh-TW is written to the library's
  `translations/zh-TW.json` (git-ignored with the folder). The commands, step by step, are
  in `tools/model-library/README.md`.
- **Served** beside the samples: every build copies the library folder into the template
  files' `svg/library/` (`https://tmpl0.gladoffice.com/svg/library/…` with the template site,
  else `dist/templates/svg/library/`); dev servers and unit tests read
  `apps/svg/library/`. The build copies the whole folder (`bundles/`, `index.json`,
  `translations/`) after the samples (`writeSvgLibrary`, `apps/web/config/music-library.ts`).
  A build without the pack has an empty library: no `svg/library/` folder and no error.
- **The source** (`@gladoffice/svg/samples`): `loadSvgAssets(lang)` returns the samples and
  then the library's assets, each `SvgAsset` with the optional `category`, `style` and
  `rig` (library assets only) and `library: true`; the index and the language's
  translations are fetched (`fetch`, not bundled) on the first call and cached for the
  session; a missing or failing index gives the samples alone. The library's folder is
  `svg/library/` beside the template files in a build and the package's own `library/`
  otherwise (`svgLibraryBase`, next to `sampleFilesBase`). A library asset's `bundle` is
  its bundle's URL there and its `url` that URL with `#<id>`; its `thumb` is empty (no
  thumbnail file), its `width` and `height` the index's, `animated` false. Listing and
  search need the index and translations alone: no bundle loads for them.
  `loadSvgAssetThumbs(assets)` returns, by id, a tile picture for each library asset of
  `assets` (the SVG text as a `data:image/svg+xml` URL), loading only the bundles those
  assets are in; `fetchSvgAsset(asset)` reads a library asset's text from its bundle. Each
  bundle is fetched at most once a session (a failed request is tried again on the next
  use). Names and tags come from
  `translations/<lang>.json` (English for `en`, a language without a file, a failed load
  and any id or tag the file lacks). `searchSvgAssets` finds every query word in the names
  or tags (the reader's language or English) and, for a query with words, lists the assets
  of the set styles first, each group in its own order (section 4, The AI and the people
  sets). A word of any lexicon language finds assets too (libraries.md, 9, Search in any
  language): `searchSvgAssets(assets, query, positions?)` and `filterSvgAssets`'s
  `positions` take the query's positions, whose words and English concepts must each start a
  word of the asset's names or tags; those assets come after the ones the query's own words
  find, with the same set-style rule. The assets the query names come first
  (libraries.md, 10, Search order; owner decision, 2026-12-02): by the shared name tiers
  over the asset's name in the reader's language and in English (the name is the query, starts with it at a word boundary, or holds every query word as a whole word), the set
  styles' assets first within each tier (owner decision, 2026-12-02); then the rest in the
  order above. Only the order changes. The fly-through panel's library follows the interface
  language (its list loaded once per language; a late list of a language left behind is
  never applied), and the agent tools load each language's list once a session. A list the
  network left partial (the samples alone, or English names) is used once and loaded again
  on the next search. The names index is built in slices before a search uses it
  (`prepareSvgNames`: the picker, the fly-through panels and the agent tools); until then a
  search keeps the order above. Acceptance
  (`apps/svg/src/samples.test.ts`): `the asset the query names comes first`,
  `names first changes only the order of the assets`; `names its assets in the language the
interface has now` (`packages/artboard/src/components/fly-through/strip/library.test.ts`),
  `repeated searches in a language reuse one asset list`, `a list without the library is
loaded again on the next search` (`packages/artboard/src/agent/svg-assets-tools.test.ts`),
  `a search uses the names index only once it is built, in slices` (`apps/svg/src/samples.test.ts`),
  `the heroes keep the names of the interface language's list when an older one comes late`
  (`packages/artboard/src/components/fly-through/strip/Panel.test.ts`). The picker asks for the positions on its first search
  (`watchQueryPositions`), and so do the in-app agent's `svg_asset_search` and the
  fly-through's layer and strip pickers (`queryPositions`). Covered: the assets' English
  tags and names that are lexicon concepts (2,680 distinct tags, 52 % of them concepts, 99 %
  of the assets with one; libraries.md, 9).
  Acceptance (`apps/svg/src/samples.test.ts`):
  `with a French interface the SVG library finds assets for a Chinese word`,
  `a cross-language hit comes after the hits of the query's own words`;
  (`apps/svg/src/assets/AssetPicker.test.ts`) `the picker finds assets for a word of another language`.
- **The picker** (`AssetPicker.svelte`, every host): above the grid, two compact selects,
  **Style** (All styles, Flat cut-paper, Mono-line, Rounded cartoon, Shaded game, Isometric,
  Hand-drawn (section 4; owner, 2026-12-03), the four
  set styles Humaaans, Open Peeps, Kenney Toon and Kenney Shape (section 4; their names are
  the sets' and may stay untranslated), Pixel art, section 15; a style no asset has is not
  offered) and **Category** (All categories and the eight categories, Tiles
  included), shown only when library assets are present, filtering
  together with the search field; the tile shows the name and the tags as today. Nothing
  else changes: without a search the grid lists the assets in the browse order
  (libraries.md, 8: the category rail, the templates that use each, rigged characters,
  the newest batch; `browse`, set by `loadSvgAssets` from `apps/svg/library-usage.json`),
  with a search in its own order. Choosing an asset fetches it and the host places it as today (an asset in
  this format is inserted natively, section 13; the SVG Vector editor opens it rigged,
  section 11). The picker shows a library tile's SVG itself (`loadSvgAssetThumbs`), and
  asks only for the tiles it shows: the page of tiles on screen, so a category or a search
  loads the bundles of the assets it shows, never the others. New strings: the two labels, the two "All" options (two strings: a language may
  inflect "all" by the noun) and the nineteen option names (eleven styles, eight categories),
  in every language; every host passes them with its other picker strings (`labels.style`,
  `labels.category`, `labels.allStyles`, `labels.allCategories`, `labels.styles[style]`,
  `labels.categories[category]`). A sample has no style or category: choosing one hides
  the samples.
- **Lazy**: the picker module, the index and the translations load only when a host opens
  the source, and a bundle only when a tile, an insert or New from asset needs one of its
  assets; the first-open budgets of every editor are unchanged
  (`tools/check-web-build.mjs`).
- **Where an asset is used** (owner, 2026-11-18): `node tools/svg-assets/usage.mjs <id>
[--json] [--templates <dir>] [--gen <dir>]` lists every template in
  `packages/templates/templates` with an element whose `assetId` is `<id>` (section 13),
  one line each: template id, English title and how many elements carry it. `--gen <dir>`
  also lists the template generators under `<dir>` (any `gen*.mjs`, at any depth) whose
  text calls `asset('<id>'` (either quote); generators live outside the repository, so it is an option and
  never a default. `--json` prints `{ id, templates: [{ id, title, elements }], generators:
[path] }`. It only reads; a template made before provenance existed carries no
  `assetId` and is not listed.
  `assetUses(templates)` counts, for every asset, the templates that use it (each once); the
  template build writes the counts into `apps/svg/library-usage.json` (libraries.md, 8).
- **Videos after a redraw** (owner, 2026-11-18; tools 2026-11-22). A redraw replaces an
  asset's text in its bundle, so a video template made before it still holds the earlier
  drawing. `node tools/svg-assets/usage.mjs --stale [--json] [--templates <dir>] [--packs <dir>]
[--library <dir>]` lists them: every element whose `assetPack` draws its `assetId`
  otherwise than the library does now, one line each (template id, asset id, recorded pack,
  elements), compared without the file's `<metadata>` (a new name, tag or pose changes no
  frame). The recorded pack is read from the packs cache's extracted copy (`--packs`,
  default `<packs cache>/extracted`, tools/packs), the library from `apps/svg/library`; a
  pack missing there is listed as `pack not extracted`, never guessed. A template without
  `assetPack` is not listed (its generator run tells which drawing it used). Each listed
  template is then brought up to date from its generator, never by hand: the generator is
  run twice, once on the packs it recorded (the **base**, which must reproduce the template
  but for the edits made in the repository after it) and once with the redrawn assets
  (**next**), and `node packages/templates/tools/regen-merge.mjs <base.json> <next.json>
<template id> [--write]` carries the difference over: a value the regeneration changed is
  taken from next where the template still holds the base's value; a value the repository
  changed after the generation (translations, a re-scored sound track, a re-cast figure, a
  winding or hair-order repair) is kept where the regeneration left it alone; a value both
  changed is taken from next and reported as a conflict, so the repairs are run again
  (`fix-winding.ts --write`, `hair-order.ts`) and the frames reviewed. An array whose items
  are all objects with distinct `id`s, and whose base and next hold the same ids (page
  elements, the children of a group the regeneration did not redraw), is matched by id: an
  element the repository added (a contact shadow, a floor line) or removed stays so, and the
  order is next's where the regeneration reordered the items (an added one after the element
  it follows) and the repository's otherwise (both reordered: next's, reported). Other arrays
  of different lengths, a redrawn figure's pieces among them, are one value. With `--write`
  only the changed values are rewritten in the template's text (tools/lib/json-text-edit.mjs), every other byte kept. An asset whose
  redraw no longer fits the film (another view, a part missing) stays on its recorded pack
  and is logged for a new drawing; its elements keep their `assetPack`. A regenerated
  group's `assetPack` names the pack that pins its bundle in `packs.json`. Where a film's
  generator is gone (the job folders are not kept), **base** is the template as first
  imported (its git history, before the repository's later edits) and **next** is that file
  with each stale group rebuilt from the redrawn asset by the converter of section 11
  (`assetElements`), after a check that the converter reproduces the recorded drawing at the
  group's scale; the merge is the same.
- **Map outlines** (owner decision, 2026-12-03). The world, the seven continents and a few
  regions are drawn in-house from Natural Earth (public domain; assets-sources.md, Map data) by
  `node tools/svg-assets/natural-earth.mjs --data <folder> --out <folder>`, which reads the
  unzipped `ne_50m_land` and `ne_110m_geography_regions_polys` downloads with its own shapefile
  reader (`lib/shapefile.mjs`; the download is data, nothing in it runs) and writes one asset
  per map, checked as it is written. Land only, as one filled shape: the land polygons are
  filled into a raster at 4 cells per unit, the wanted cells traced back to rings
  (`lib/outline.mjs`), so there is no inner border, and simplified (Douglas-Peucker, the
  smallest tolerance from 0.45 units that keeps the file under 20 KB; islands under 4 square
  units are left out). No country border, name, label, flag or claim. A **continent** is the
  land nearest to Natural Earth's continent and island-group areas of that `REGION`
  (Lambert azimuthal equal-area about its centre; Oceania keeps land between 110° E and 180°
  and 50° S and the equator, so the far Pacific islands do not shrink Australia); the
  **world** is Equal Earth without Antarctica; a **region** (Southeast Asia, East Asia, South
  Asia, the Middle East, Central America, the Caribbean, the Mediterranean, Scandinavia) is the
  land inside a rectangular frame round a longitude and latitude box, cut straight at the
  frame, not a set of countries. Each is a `symbols` asset, `mono-line`, `view: "top"`, `rig:
"none"`, no size, id `symbols-map-<map>-mono-line`, two swatches that look alike (`ground`, the
  land fill `#2F4858`, and `outline`, the 3-unit coastline on a group round it, `#2F4857`, so a
  recolour of either gives an outlined map; one step apart, because the editor matches a
  stroke to its layer's own swatch first and one colour would recolour the coastline with
  the land), author `GladOffice (Natural Earth data)`, CC0-1.0 like the rest of
  the library. A drawing a model makes from one of these outlines
  (`symbols-world-map-in-six-colours-flat-cut`) names both in its author:
  `Claude Opus 5.6 medium + Natural Earth data`. Acceptance (`tools/svg-assets/tests/natural-earth.test.mjs`): `the shapefile
reader reads polygon rings and dBASE fields`, `the shapefile reader refuses a record that runs
past the file`, `traced cells give one ring per area and keep diagonal neighbours apart`, `a
continent map keeps only its own land and passes the checker without warnings`, `a framed
region map cuts the land at its frame and passes the checker without warnings`, `a recolour of
the land leaves the coastline: the ground and outline swatches differ`.
- **Acceptance** (`tools/svg-assets/tests/import.test.mjs`, `apps/svg/src/samples.test.ts`,
  the picker's component test; E2E `e2e/web/svg-assets.spec.ts`): `import puts approved
assets into their bundles and rebuilds the index`, `a new batch adds to the existing
bundles`, `the library adds at most 100 files, whatever its size`, `import refuses an asset with checker
errors`, `a later folder overrides an earlier one`, `import is idempotent`, `the index
holds exactly its fields, sorted`, `the library index declares CC0-1.0`, `a dry run writes nothing`, `import reads metadata stored
with entities`, `import keeps a declared start: "empty" and refuses it where nothing opens from
nothing`, `import records the provenance of a set-style asset and lists it in
ASSET-MODIFICATIONS`, `import refuses a set-style asset without a CC0 record of its own set`, `import renames a
numbered set-style id from its name and keeps the delivered id`, `import puts a set-style name
in sentence case and keeps proper nouns`, `import tags the covid-19 figures mask and medical`,
  `import waives only the named diagnostics of a waived asset`
  (`tools/svg-assets/tests/import.test.mjs`), `writes the svg library beside the
svg samples` (`apps/web/tests/template-site.test.ts`), `loadSvgAssets adds the library after the samples with
category, style and rig`, `listing the library loads no bundle; a tile's thumbnail loads
only its own bundle, once`, `fetchSvgAsset reads a library asset from its bundle`, `the
picker loads the bundles of the tiles it shows only`, `a missing library index gives the samples alone`, `library
names and tags come from the language's translations, English where missing`, `the picker
filters by style and category together with the search`, `the style select offers only the styles the assets have`, `the style and category selects
show only when library assets are present`, `the library index loads only when the source
opens` (check-web-build), `a library asset inserts natively and opens rigged` (E2E, skipped
  when the build has no library: the pack is not in git);
  `tools/model-library/tests/translate.test.mjs`: `--svg-library exports, merges and checks
the library's names and tags like the samples'`; `tools/tests/zh-tw.test.mjs`: `the SVG
library names get zh-TW once translated, git-ignored`.

## 15. Pixel assets (owner, 2026-11-19)

A family of pixel-game assets in a fifth style, `pixel`: side-view platformer pieces (`pf`
in the id: `tiles-pf-grass-top-pixel`), top-down RPG pieces (`td`), and shared UI (`ui`) and
effects (`fx`), about 400 assets (owner, 2026-11-19: the whole list, no cut). Pixel art does
not survive rotation, smooth scaling or the 1000-unit box, so this section replaces
sections 1–6 for `style: "pixel"` where it says so; everything it does not mention holds.

- **Drawn as text, built by the converter.** The drawer writes a `.px` text grid (one
  palette letter per art pixel; the format is `tools/svg-assets/pixel/README.md`) and
  `tools/svg-assets/pixel/build.mjs` makes the SVG. A pixel asset's SVG is **exactly what
  the converter makes of its pixels**, byte for byte; the checker reads the pixels back from
  the SVG, rebuilds it and fails anything else (`pixel-source`), so every rule of the `.px`
  format holds for the SVG too. The `.px` sources are kept in git,
  `apps/svg/pixel-sources/<id>.px` (CC0 1.0 like the assets; text, a few KB each), and the
  import tool copies each one there (section 14).
- **Root** (replaces section 1, Root): `viewBox="0 0 W H"` in art pixels (W × H is the
  grid, 1–256 each), `width` and `height` the grid times `k`, the largest whole number that
  keeps the longer side at most 1000 (16 → 62, 24 → 41, 48 → 20, 128 → 7), and
  `shape-rendering="crispEdges"`. Elements: `svg`, `metadata`, `gladoffice:asset`, `g`
  (frames only) and `path`; each path is one colour, `fill` and `data-gladoffice-swatch`,
  its `d` whole-pixel rectangles (`M x y h w v h h -w z`). No stroke, gradient, curve or
  transparency (a frame group's `opacity="0"` aside).
- **Metadata** (section 2): the usual fields with `style: "pixel"`; `category` adds
  **`tiles`** (terrain and other pieces that fit together; pixel only); `view` is `side`,
  **`top`** (the ground seen from above, standing things showing their
  front) or `icon`; `rig` is **`frames`** (pixel only) or `none`; `size` is `null` (one art
  pixel is the same size in every pixel asset, a 16-pixel cell about one metre, so pixel
  assets fit together without the scale chart); `ground` is the row under the lowest painted
  pixel of the first frame for a side-view person, animal or vehicle, else `null`; the
  swatches are the palette's swatches the asset uses (any number; section 3's four to six
  does not apply); `bones` is `{}`, or `{ "sprite": { "parent": null, "pivot": [W/2,
ground or H] } }` for `frames`; `poses` is `{}`. One more field, required for pixel and
  only for pixel: `pixel: { grid: [W, H], zoom: k, palette, tile?, frames? }`, `tile` being
  `{ kind, set?, piece? }` and `frames` `{ fps, clips: { <clip>: [<frame>…] } }`.
- **Palettes** (`tools/svg-assets/pixel/palettes/`): `meadow-24` (platformer), `hearth-16`
  (RPG) and the four-shade `moss-4`, our own values (CC0 1.0). Every colour of an asset is a
  colour of its palette (`pixel-palette`). The four-shade version of any asset is a swatch
  swap by lightness (`shadeOf`, `px-core.mjs`), never drawn apart; `pixel-moss` warns when
  two touching materials fall to one shade.
- **Compose** (`tools/svg-assets/pixel/compose.mjs`): a `.pxmap` of assets becomes ONE
  picture, a crisp SVG in art pixels (one path per colour) or a PNG scaled by a whole number
  with nearest-neighbour pixels, at one frame (default the first) and optionally in a
  four-shade palette. Templates and pictures place a composed map rather than many single
  tiles, so no hairline seams appear at fractional zoom. Acceptance
  (`tools/svg-assets/pixel/tests/pixel.test.mjs`): `compose draws a map as one crisp SVG and a
whole-scale PNG, optionally in moss-4`.
- **Pictures** (`tools/svg-assets/pixel/check-picture.mjs`): a pixel-art picture (a composed
  map, or an image post-processed to the grid) passes only when every scale × scale block is
  one colour, every colour belongs to the declared palettes, its size divides by the scale and
  it is at most 400 KB. Acceptance: `check-picture passes a composed whole-scale picture and
fails blur and foreign colours`.
- **Insert for templates** (`tools/svg-assets/pixel/insert.mjs`, Node 22.18 or later: it
  loads the app's own converter, `svg-asset-native.ts`, through Node's type stripping and a
  small resolve hook, no dependency): prints the native elements a template places (one
  element, JSON, to stdout or `--out file.json`) exactly as the host's insert makes them
  (section 13 and Hosts below). Ids are deterministic: `--prefix p` (default the asset id
  or the map's file name) gives the outer group `p` and the elements inside `p-1`, `p-2`, …
  in document order. `--scale k` (a whole number, default 4; anything else is refused) sets
  page px per art pixel; `--x`/`--y` place the top left of the grid and are **snapped** to
  the nearest multiple of k (a note on stderr says so), so pieces placed on one grid line
  up.
  - **An asset** by id, read from the library's bundles (`apps/svg/library`), else from its
    `.px` (`apps/svg/pixel-sources`, or the folders given; the SVG is the same build). It
    records `assetId`, and `assetPack` when it was read from a bundle that `packs.json` pins
    (as the picker does). `--clip <name>` plays that clip instead of the first (it becomes
    the first of `assetFrames.clips`); `--flip` mirrors the asset (a character faces right;
    every box, path, pivot and rig point is mirrored in place, since a group has no flip);
    `--palette moss-4` recolours every fill and the asset's swatches by lightness, as
    `compose.mjs` does.
  - **A `.pxmap`**, composed as `compose.mjs` does (`--frame`, `--palette`), becomes ONE
    plain group named after the map, one shape per colour (no seams between tiles). A map
    is not one asset, so it records no `assetId` and no swatches; it records `assetIds`,
    the sorted ids it draws (an `app` field of `.glad`, docs/format/glad.md), which `usage.mjs` counts as a use of each (no host reads the
    field; it is kept like any other).
  - The template checker does not warn on a non-whole scale yet: it would need the grid on
    the element (later).
  - Acceptance (`tools/svg-assets/pixel/tests/insert.test.mjs`): `insert places a library
pixel asset at a whole scale with assetId, assetPack and snapped position`, `insert
refuses a scale that is not a whole number`, `insert plays the chosen clip and mirrors
with --flip`, `insert recolours to moss-4 as compose does`, `insert places a composed map
as one group with the ids it uses`, `insert ids are deterministic with a prefix`;
    (`tools/svg-assets/tests/usage.test.mjs`) `usage counts a composed map's assetIds`.
- **Frames** (the swappable parts of section 8, used now): an animated asset has one
  `<g data-gladoffice-bone="sprite" data-gladoffice-slot="sprite"
data-gladoffice-skin="<frame>">` per frame, the first without `opacity`, every other one
  `opacity="0"`, so a browser, a thumbnail and a plain insert show the first frame. Clips
  name frames in play order at the asset's `fps`. Pixel art moves by frames, never by
  rotating parts; a character faces right and hosts mirror it.
- **Tiles**: `tile.kind` is `fill` (repeats both ways), `wrap-x` (sideways: parallax
  layers), `strip-y`, `slice9` (pieces `top-left`, `top`, `top-right`, `left`, `fill`,
  `right`, `bottom-left`, `bottom`, `bottom-right`, inner corners), `slice3` (`left`,
  `middle`, `right`) or `edge13` (the 9 pieces of `slice9` plus four inner corners). Where
  two pieces of one `set` can sit side by side, the facing edges are the same pixels: A's
  right column is B's left column, A's bottom row is B's top row, a repeating piece's
  left column its right column (`tile-seam`, checked across the assets checked together;
  inner corners are judged on the review map). A lone `fill` or `wrap-x` tile whose
  opposite edges differ warns (`tile-seam`).
- **Checker** (section 9): for pixel, the rules of sections 1–6 that need vector drawing
  (the 1000 box, decimals, swatch counts, scale, padding, rigs, poses, strokes, craft) do
  not apply. Errors: `pixel-source` (the root, the elements, a path that is not whole
  rectangles, or a file that is not what the converter makes of its pixels), the `.px`
  format's rules on the pixels read back (`header`, `palette`, `rows`, `frames`, `clip`,
  `fps`, `size`), the `pixel` field, `tile-seam` between pieces of a set. Warnings:
  `ground` (a grounded frame whose feet leave the first frame's ground line), `clip` (a
  frame in no clip), `size` (over 24 KB; 40 KB fails), `pixel-moss`, `tile-seam` on a lone
  `fill` or `wrap-x` tile.
- **Library** (section 14): pixel assets go into `<category>--pixel.json` bundles like any
  style; `tiles` exists only in pixel, so the library holds at most 7 × 11 + 1 bundles, the
  index and the translations: 100 files (section 14). The import tool also requires `<id>.px` beside
  `<id>.svg`, refuses an SVG that is not the build of that `.px`, and copies the `.px` to
  `apps/svg/pixel-sources/`.
- **Hosts.** No new control anywhere (owner, 2026-11-19); a pixel asset is placed at whole
  multiples of its grid so every art pixel stays square:
  - **Picker** (section 14): the Style select gains **Pixel art** and the Category select
    **Tiles** (two new strings in every host's picker strings; translated as interface
    strings, English until then). A pixel tile is drawn at the largest whole scale that
    fits the tile, `max(1, floor(min(tile width / W, tile height / H)))` (the index's
    `width` and `height` are the grid), centred, `image-rendering: pixelated`; never 7.5×.
  - **Native insert** (section 13): a pixel asset is placed at 4× its grid (a 16 × 24
    character is 64 × 96), sized from the grid, not the viewBox's 1000; into a placeholder
    at the largest whole multiple of the grid that fits its box (at least 1×). Its paths
    are shapes as usual. A `frames` asset becomes one part group per frame, named after
    the frame and recording it (`assetFrame: "<frame>"`), the first shown, the others at
    opacity 0 (what every still view and export shows); the asset group records
    `assetFrames: { fps, clips }`. It plays its first clip, looping, as Custom motion
    steps of hold opacity keyframes: one `loop` step on each frame group the clip names
    and on the first frame, the clip's slots long at the asset's fps (`slots × 1000 /
fps` ms), each slot's frame at opacity 1 and the others at 0, every keyframe eased
    `steps(1)` and the step `steps(<slots>)` (a sampled effect eased `steps(n)` is stepped
    at its n frames exactly, as `on-twos` is at 12 fps), the last slot held to the end. On a frame group a step's opacity is the
    frame's opacity itself, not a factor of its rest opacity (its compiled `base` is 1;
    the video export captures it at full opacity), so a hold key can show a frame that
    rests hidden. The user changes or removes the steps with the existing motion controls.
  - **SVG Vector editor** (section 11): a `frames` asset opens with one group per frame
    named after it, the first frame shown and the others at opacity 0, the clips and fps
    kept in the project's `asset` (`frames: { fps, clips }`), and the Bones panel's Motion
    menu lists the asset's clips (each by its id, as the asset names it: asset data, like
    the frame names); choosing one writes hold opacity keyframes for the frame groups at
    the playhead, the clip repeated to the document's end (at least once; the document
    grows to fit), one undo step, and shows Animate mode, as a standard rig's motion does.
    The animated SVG, Lottie and video exports play them as they play hold keys.
- **Pictures** (owner, 2026-12-04). Every pixel asset is also a picture of the picture
  library (`packages/templates/IMAGES.md`, section 11c): it stays in the SVG library, and
  `tools/svg-assets/pixel/raster.mjs` makes its picture from the same `.px` (the `.px` stays
  the one source; the SVG and the picture both derive from it). A still is a **PNG** at its
  native grid size (one image pixel per art pixel), RGBA, `.` fully transparent, every other
  pixel its palette colour, opaque. Every animated asset (`rig: frames`, 144 of the 394) is an
  **APNG** at its native size (owner, 2026-12-04) that plays its **first clip that moves**:
  the first clip in play order (as the hosts' native insert does, Hosts above) unless that
  clip holds one frame only (`idle = closed`, 28 assets), then the next clip in order that
  shows two frames or more (`open = closed opening open`); when no clip moves, every frame
  once in file order. It loops forever (`num_plays` 0): one APNG frame per slot of the clip, consecutive repeats of one frame
  merged into one APNG frame with the summed delay, each slot `1000 / fps` ms (the delay is
  written exactly as `slots / fps` seconds: `delay_num` the slots, `delay_den` the fps). The
  first APNG frame is the default image (what a reader without APNG shows and the library's
  thumbnail draws): the clip's first frame. Every APNG frame covers the whole grid and
  replaces the one before (`dispose_op` none, `blend_op` source). The bytes are deterministic (filter 0 on
  every row, zlib level 9, no time or text chunk): the same `.px` gives the same file.
  `node tools/svg-assets/pixel/raster.mjs <file.px | folder>... [--out dir]` writes
  `<id>.png`; the picture import (IMAGES.md, section 11c) calls the same function. The PNG
  writer is `tools/svg-assets/pixel/png.mjs`, shared with `compose.mjs`. Acceptance
  (`tools/svg-assets/pixel/tests/raster.test.mjs`): `a still pixel asset becomes a PNG at
its grid size whose pixels are the SVG's`, `an animated pixel asset becomes a looping APNG
of its first clip, each frame the SVG's frame group, delays from the fps`, `consecutive
repeats of a frame merge into one APNG frame`, `a first clip that holds one frame is passed
over for the next clip that moves`, `the transparent pixels stay transparent`,
  `every library pixel asset rasterises to the pixels of its SVG`, `a second run gives the
same bytes`.
- **Originality.** Our own designs only: no known game's characters, items, blocks, pipes,
  HUD layouts, level layouts or console palettes (the plan's not-like list, carried in each
  Dot package and in each list row's `not_like`).
- **Acceptance** (`tools/svg-assets/tests/pixel.test.mjs`, `node --test`): `a pixel asset
built by the converter passes the checker`, `a pixel SVG that is not the converter's
build fails pixel-source`, `a pixel colour outside its palette fails`, `tile pieces of a
set whose facing edges differ fail tile-seam`, `a lone fill tile whose opposite edges
differ warns`, `two touching materials that fall to one moss shade warn`, `pixel bundles
and the tiles category raise the library to 100 files`, `import requires the .px beside a
pixel SVG, refuses a mismatch and copies the .px to the sources`;
  (`tools/svg-assets/pixel/tests/*.test.mjs`) the `.px` format, the converter, the editor's
  round trip; hosts: `a pixel asset inserts at 4× its grid with one part group per frame`,
  `an animated pixel asset plays its first clip as hold opacity keyframes`, `a frames asset
opens in the SVG Vector editor with its clips in the Motion menu`, `the picker draws a
pixel tile at a whole scale`.

## Acceptance

`tools/svg-assets/tests/check.test.mjs` (`node --test`):

- `a valid flat-cut humanoid asset passes`
- `a valid parts asset and a still pass`
- `the Astra pilot person, re-rigged to humanoid-v1, passes`
- `the trotting dog, re-rigged to quadruped-v1, passes`
- `a file without metadata fails with the rule name`
- `forbidden elements, attributes, transforms and external references fail`
- `a colour without its swatch, or different from it, fails`
- `fewer than four or more than six swatches fail, and mono-line takes two to four`
- `a nested bone group and an unknown bone fail`
- `a missing required bone or a wrong parent fails`
- `a limb drawn far from its setup direction fails`
- `a pivot outside its parts fails`
- `a size outside the scale class fails`
- `a humanoid not drawn at 2 mm per unit fails`
- `mono-line with two stroke widths fails`
- `the checker accepts the target line weight and rejects an over-heavy drawing`
- `gradients outside shaded-game fail`
- `a file over its size limit fails`
- `the four set styles are styles: a person in each passes`
- `humaaans and open-peeps follow flat-cut's outline and gradient rules; the Kenney set styles allow linear gradients`
- `the set styles skip the proportion rows and the hand and shoulder rules`
- `the set styles' size limits: 40 KB for humaaans, 80 KB for the other three`
- `the gradient set styles skip the skin rules`
- `the set styles skip far-tone and skin-consistency: the source's colours are authoritative`
- `an outline that rings a limb joint fails as an exposed joint cap`
- `in a shipped pose nothing but a foot goes below the ground`
- `a posed preview stands on its lowest foot`
- `a pose whose views leave out the asset view is refused`
- `posing helpers use only the poses an asset declares for its view`
- `a gradient-filled shape may have an outline stroke`
- `a drawing that spans less than 80 % of its box on both axes fails`
- `a long prop held in a hand warns unless it points down in setup and the walk poses`
- `shaded-game warns on a flat value spread`
- `landmarks: the long-armed presenter has short legs, not long arms`
- `a straight horizontal arm in a shipped pose warns stiff-arm`
- `hands that hang away from the body or shoulders too wide warn in a front view`
- `a move between subpaths draws nothing, and Z draws the closing edge`
- `the joint-recipe references pass with no joint or held-prop problem`
- `a character-large or character-small humanoid fills the box instead of 2 mm per unit`
- `a parts asset may carry ready motions, and a wrong one is named` (`tools/svg-assets/tests/motions.test.mjs`)
- `the index lists the ready motions of a parts asset` (`tools/svg-assets/tests/import.test.mjs`)

`packages/artboard/src/media/svg-asset-motion.test.ts`:

- `a parts asset's own motion becomes a keyframes step on each part that moves`
- `a moved parent carries its children, its scale and opacity stay its own`
- `a wheel spins whole turns through its loop`
- `a figure on a standard rig walks with a planted foot on the ground, and says how fast`
- `an unknown motion names those the asset has`

`tools/svg-assets/tests/styles.test.mjs` (`node --test`; the isometric and hand-drawn styles,
section 4, with hand-made fixtures in `tests/fixtures/styles/`):

- `a valid isometric crate and a valid isometric house pass`
- `an isometric drawing in perspective fails iso-angle`
- `an isometric drawing that mixes the 30° and the 2:1 axes fails iso-angle`
- `an isometric swatch in four colours fails iso-faces`
- `isometric refuses gradients, outlines round filled shapes, a standard rig and a side view`
- `a valid hand-drawn mug and a valid hand-drawn leaf pass`
- `a hand-drawn circle, rect or line element fails hand-path`
- `a hand-drawn stroke with square caps or outside 3 to 16 fails hand-stroke`
- `a hand-drawn physical object's stroke is outside the line weights`
- `a hand-drawn file with more than eight colours fails hand-palette`
- `hand-drawn takes two to six swatches and 80 KB`
- `ruled hand-drawn lines warn hand-wobble`
- `shaded-outline warns on a hard contour of dark strokes`
- `cartoon-outline warns when rounded-cartoon parts lose their dark outline`
- `cartoon-outline skips fill edges on the viewBox border (P4 layered scenes)`
- `cartoon-outline counts a part filled in the outline colour as its own outline and skips soft parts`
- `rounded-cartoon hands are 0.45–0.60 head heights from wrist to fingertip`
- `pose-ground checks each walk key and its mirror`
- `posing an asset rotates each bone group about its pivot down the chain`
- `a folder report lists every asset with its verdict`
- `the rig files are consistent: parents exist, no cycles, poses name known bones`
- `a foot that floats above the ground in the setup pose fails (foot-ground)`
- `every standard pose lists its contact feet, and a contact foot off the ground warns (contact)`
- `a knee drawn bent backwards fails, a knee bent forward passes (bend-side)`
- `a leg longer than the hip is high warns (leg-fit)`
- `a limb child drawn after its parent warns (limb-order)`
- `a knee whose parent stops short of the pivot fails (joint-disc)`
- `a gradient shared by two bones fails (gradient-scope)`
- `a held prop whose grip is outside the hand warns (prop-grip)`
- `a shade tone lighter than its base warns, in perceived lightness (tone-ramp)`
- `a shaded-game figure with skin, cloth, leather and metal all four fails (materials)`
- `the materials present on a shaded-game figure warn when two bases are under 30 L* apart (material-spread)`
- `far limbs no darker than the near ones warn in a side view (far-tone)`
- `skin-consistency and skin-blob flag a second skin and thumb patches`
- `vehicle-view wants round wheels on one ground line`
- `a vehicle's wheels stay planted when its body bounces or tilts in a part position`
- `start: "empty" is accepted only on a parts asset whose every part opens from nothing`
- `a part position may be blank only when the asset declares start: "empty"`
- `an aircraft may leave the ground only in a part position its hints declare as take-off, flight or retract`
- `a grounded root may leave or rock on the ground only in a part position that moves it by its own translateY or rotate hint`
- `a file written by --part passes --part-position; the transform is read, not waved through`
- `in a part position a pivot moves with its bone, so a child of a part at the end of its hint passes (pivot)`
- `a joint hidden at rest but open at the range extremes warns (rom-sweep)`

`tools/svg-assets/tests/joint-audit.test.mjs` (`node --test`; fixtures in
`tests/fixtures/joint-audit/`: library drawings before and after the 2026-11-19 joint fixes,
a current library drawing and Fable's redraws):

- `a prop the hand holds but a body bone carries warns, and fails when a shipped pose takes the hand off it (held-prop-on-body)`
- `worn pieces and props slung on the torso are not held props (held-prop-on-body)`
- `a knee drawn a few degrees backward fails, the same knee on the hip–ankle line passes (knee-bent-backward)`
- `an outline disc wider than the limb that rings the bent elbow warns, the shrunk disc passes (wide-joint-disc)`
- `a shoe top on the ankle that rings it warns (hem-on-joint)`
- `hair above the crown of a worn hat fails, the redraw with the hair under the hat passes (hair-above-hat)`
- `the joint-recipe references pass the joint-audit rules`

The importer (`apps/svg/src/library/asset-import.test.ts`):

- `opening an asset builds its rig, IK and swatches`
- `opening an asset moves nothing in the setup pose`
- `an asset framed by a wider viewBox keeps its bones on its parts`
- `an opened asset saves as the editor's own file and keeps its swatches`

Insert into a drawing (`apps/svg/src/store/insert-asset.test.ts`):

- `two inserted assets with the same gradient id keep their own colours`

The motion library (`apps/svg/src/library/motion.test.ts`,
`apps/svg/src/components/BonesPanel/BonesPanel.test.ts`):

- `the Motion menu offers the rig's motions for the asset's view`
- `the jump motion's keys are the rig's jump poses, and an asset's own values play in them`
- `a standard walk applies to every humanoid in the pilot`
- `every motion of both rigs applies at the playhead and gives finite poses`
- `sit keeps the dog's paws planted with its own values`
- `a motion that bends a limb the other way flips its IK bend`
- `a ball or wheel on the root rolls with the travel instead of sliding with it`
- `applying a motion is one undo step at the playhead`
- `the Motion menu applies a motion at the playhead in one undo step`
- `offers no Motion menu without a standard rig`

Blending (`apps/svg/src/library/motion-blend.test.ts`):

- `the rig files name upperBody and lowerBody masks of their own bones`
- `a motion after a walk stands where the walk stopped and does not bob`
- `an upper-body wave over a walk leaves the feet, legs, hips and root exactly as they were`
- `a lower-body walk under a wave keeps the wave and carries the arms along`
- `a crossfade starts at the base, ends at the motion and never flips a bone between frames`
- `a once motion with a crossfade blends back to the base before its end`
- `an additive idle over a walk adds its offsets times the weight and keeps the feet planted`
- `an additive idle on a walking dog keeps its paws planted`
- `the exported bone animation of a blended result matches the sampler`
- `a blend keeps what plays after it, a one-leg mask on the body and a wheel on the travel`
- `applyMotion op: applies, blends and refuses what it cannot do`

Later in this line (each with its tests): the swatch panel (`changing a swatch recolours every use in one undo step`),
native insert (`an asset inserts as one group per bone group`).

Swatch panel (`apps/svg`): `a document with swatches shows the Swatches tab and one without
does not`, `changing a swatch recolours every use in one undo step`, `changing a base colour
moves its tones by the same HSL offset`, `changing a tone recolours only the elements that
name it`, `a recolour follows outline strokes, gradient stops and colour keyframes`, `a
colour set by hand drops the element's swatch reference`, `swatches survive save and reopen`
(`apps/svg/src/store/swatch-commands.test.ts`, the tab in
`apps/svg/src/components/SwatchesPanel/SwatchesPanel.test.ts`); (`packages/ui/tests/swatches.test.ts`) `recolouring a swatch keeps each tone
offset from the base in HSL`, `a reference names a base or a tone`.

Native insert (`packages/artboard` and the host): `an asset inserts as one group with a group
per bone group in draw order`, `every SVG shape becomes a freeform shape with its fill,
stroke and opacity`, `a linear gradient is approximated in the shape's box`, `an asset fills
the selected placeholder as one undo step`, `an editor-file SVG asset is still placed as a
picture`, `recolouring a swatch in the properties panel recolours every shape that names
it`, `a colour set by hand drops the shape's swatch reference`, `a part keeps its pivot and a
Custom motion step turns it about the pivot`, `the asset group keeps the rig with each
bone's parent, pivot and end`, `two assets with the same gradient id keep their own
colours`, `the converter loads only when an asset is inserted`
(check-web-build budgets unchanged); the Motion menu (section 10) `a figure picks a motion or
none from the Motion menu, each one undo step`, `the Motion menu says when the motions cannot be
loaded, and asks again when it next opens`, `the motions are baked when the menu opens, not at each
change of the drawing`, `no Motion menu for a drawing without motions or a printed document`, `a
motion takes the place of the last one, None removes it, and other effects stay`, `the present
motion is told from the steps, and none or an edited one is not named`, `a library asset is found
by its id alone, with its own motions`, `the build names the library assets with motions of their
own`; pieces of one path
(`packages/artboard/src/utils/winding.test.ts`) `two overlapping pieces that run opposite ways
fill their overlap`, `a piece inside another stays a hole`, `a ring inside a turned piece
turns with it and stays a hole`, `pieces that do not overlap and evenodd paths are left as
they are`, `a second run turns nothing`; (`packages/templates/src/fix-winding.test.ts`) `the
chemist's hair fills where the bun overlaps it`; (`packages/pptx-artboard/tests`) `an inserted asset
exports as freeforms in draw order`; E2E
`e2e/web/svg-assets.spec.ts`: `a library asset inserts as native shapes and recolours by
swatch`.

Provenance (section 13): (`packages/artboard/src/media/svg-asset-native.test.ts`) `the asset
group records the library id from the metadata`; (`packages/artboard/src/media/svgAssets.test.ts`)
`a library asset chosen from the source records its id and pack`, `a dropped asset file
records its id and no pack`, `a sample records its id and no pack`, `provenance survives
save and reopen, copy and paste`, `a new picture source drops the provenance`;
(`apps/svg/src/samples.test.ts`) `a library asset names the pack its bundle came from`;
(`apps/web/tests/template-site.test.ts`) `the library packs map each bundle to the pack
packs.json pins it to`; (`tools/svg-assets/tests/usage.test.mjs`, `node --test`) `usage
lists the templates whose elements carry the id, with title and count`, `usage --json
prints the same as JSON`, `usage --gen lists the generators that call asset with the id`,
`usage --stale lists the elements whose recorded pack draws the asset otherwise than the
library`, `usage --stale ignores a change of metadata and names a pack it cannot read`;
videos after a redraw (`packages/templates/tools/regen-merge.test.mjs`) `a regenerated
template keeps the edits made after its generation`, `a value both sides changed is taken
from the regeneration and reported`, `arrays of different lengths are replaced whole`,
`elements are matched by id, so the elements the repository added or removed stay so`,
`writing changes only the regenerated values in the template text`;
E2E `e2e/web/svg-assets.spec.ts`: `a natively inserted library asset records its id and
pack`.
