<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Design, text and shape formatting

Part of [editors.md](../editors.md).

### Text highlight (Slides P3)

- A run's `highlight` (schema 3, run only like `href`) paints a colour behind its text:
  the text toolbar's Text Highlight Color offers PowerPoint's fifteen colours and No
  Color, on the selection while editing or on whole boxes. PowerPoint's
  `<a:rPr><a:highlight>` imports and exports as it.
- **Acceptance:** `a highlighted run round-trips as <a:highlight>`.

### Comments (Slides P3)

- **Model (schema 3):** `Page.comments` — `id`, `author`, `text`, `at` (ISO time), `x`
  and `y` (page px, where its badge sits). Which comment of the file each one is
  (PowerPoint's author id and index) stays in the import's source map, not the document.
- **Comments pane** (a panel tab, with the slide's count): the slide's comments, oldest
  first, with author and time (in the app's language, following a live switch); a box
  to post a new one (Ctrl/⌘+Enter or Post), and Delete on each. The author name is asked
  once and kept in this browser. New Comment in the element and slide menus opens the
  pane with the box focused; a comment made with an element selected sits at the
  element's corner. The presenter view's clock also uses the app's language.
- **Canvas:** a small badge per comment at its place, on the canvas only (thumbnails,
  the show, print and exports leave them out); clicking it opens the pane.
- **PowerPoint:** classic comments (`ppt/comments/commentN.xml` and
  `ppt/commentAuthors.xml`) import and export; saving onto the original adds new comments
  and deletes removed ones, and leaves the others as they are. A comment's position
  (`p:pos`, 1/576 inch) maps to page px both ways.
- **Threads** (2026-12-01, for the agent's comment ops: agent-editors.md, Comments,
  generated pictures, paragraphs and table sizes). A reply is a comment with `parent`, the
  id of its thread's first comment, at that comment's place; a thread's first comment may
  be `resolved` (true only). The pane shows the replies under their thread, indented, and a
  resolved thread dimmed and marked Done; a reply has no badge of its own; Delete on a
  thread's first comment deletes its replies. The pane itself adds no reply or resolve
  control. PowerPoint's classic comments have no threads: a reply saves as a comment at its
  thread's place, and `resolved` is not written to the file.
- **Acceptance:** `comments round-trip through PowerPoint`, `a comment is posted and
deleted in the pane` (E2E), `a comment's time follows the app language, live`,
  `the pane shows replies under their thread and a resolved thread as done`,
  `deleting a thread's first comment deletes its replies`.

### Find and Replace (Slides P3)

- **Ctrl/⌘+F** opens Find, **Ctrl/⌘+H** Find and Replace (PowerPoint's keys): a bar over
  the canvas searches every text of the document, text boxes, grouped text and table
  cells, page by page. Enter and Shift+Enter (or the arrows) go to the next and previous
  match: its page opens and its element is selected. Match case and Whole words only.
- In Docs, Slides and Design, a combining mark continues the word before it.
- An accented letter is found however its accent is stored, in one character or in two
  (`é`; macOS file names have two), here and in Docs (`composedText`,
  `@gladoffice/platform/composed-text`). A match is a range of the text as stored, so Replace
  changes exactly the letters found; a plain `e` is not found inside an `é`.
- **Replace** changes the match shown, which takes the style of the run it starts in
  (a match across runs leaves the other runs' styles alone), and moves on to the first
  match after the new text; **Replace All** changes every match the same way, as one
  undo step, and says how many. It walks each page once
  (`Replace All visits text boxes and table cells once`).
- **Acceptance:** `finds in text boxes and table cells, with match case and whole words`,
  `replaces one match keeping its run style, or all of them`, `a match across runs keeps
the style of every other run in the box`, `replace all across a run boundary keeps the
styling`, `an accent stored as its own character is found, and exactly it is replaced`,
  `after Replace the next match shown is after the replacement`, `find and
replace across the slides` (E2E).

### Context menus (Slides P2)

- **Elements:** PowerPoint's order: Cut, Copy, Paste; the element's own commands (Edit
  Text, Change Shape, Edit Points, table commands); Group or Ungroup; the four order
  commands; Save as Image (the selection alone, cropped, as a PNG through the host's
  save); Link; Replace and Crop Image; Set as Default Shape; Size and Position (the
  toolbar's Position popover); Format (the toolbar's Effects popover); Flip; Center; New
  Comment; then Copy and Paste Style, Duplicate, Lock and Delete. The duplicate of an element
  in a group, also one made by dragging with Alt, stays in that group, right after its
  original, and that of a section of an auto-layout page stands right after the section, as
  `duplicateElement` puts it (`a duplicate of an element in a
group stays in the group, beside its original`, `a duplicate of a section of a laid-out page
stands beside the section`, `store/editorStore.test.ts`).
- **Edit Points (shapes):** the shape's outline becomes its own path
  (`ShapeElement.path`, absolute M, L, C, Q and Z in the 0 0 100 100 viewBox; arcs become
  curves) with a handle on every vertex. Dragging a vertex moves it with the curve
  handles that touch it (a closed outline's start and end move together); Esc, Enter or
  a click elsewhere ends, one undo step; Undo ends it too and takes back what was changed
  in it, never the step before (Crop too), and every later edit is its
  own undo step again (so is an edit after a drag the system cancelled). PowerPoint: the
  path saves as custom geometry. Acceptance: `undo during Edit Points closes its gesture,
so later edits are undo steps`, `undo during Edit Points or Crop takes back only what was
changed there`, `a drag cancelled before it moved still ends, so its
gesture closes`.
- **Set as Default Shape:** `ArtboardDocument.defaultShape` keeps the shape's fill,
  outline and shadow; shapes inserted afterwards take them. PowerPoint: the theme's
  `objectDefaults/spDef` (solid fill, outline colour and width) imports and exports;
  a deck whose default did not change keeps its theme part as it was.
- **Slide background:** Paste, Select All; Ruler, Gridlines and Guides (Add Vertical and
  Add Horizontal Guide while guides show); New Slide, Layout, Reset Slide, Duplicate and
  Delete; Format Background; New Comment; then Resize and Present.
- **Text being edited:** Cut, Copy, Paste, Bold, Italic, Underline, Bulleted and
  Numbered list, Link, Select All. Menu items never take the focus, so the text keeps its
  selection. Paste reads the clipboard; where the browser refuses, a toast names the
  paste key.
- **By touch:** a finger held still for 500 ms opens the menu, as a right click does
  (`@gladoffice/ui/long-press`; Safari on iPhone and iPad sends no `contextmenu`). A move of
  10 px or more (from there a finger drags), a second finger, the pen tools and text being edited (there the
  browser's own long press selects) open none.
- **Acceptance:** `a finger held still on the canvas opens its context menu`,
  `a held finger that shakes moves nothing, and a slide after the menu moves nothing`
  (`canvas-gestures.test.ts`), `context menus follow PowerPoint's order, and text has its own` (E2E),
  `edit points moves a vertex with its curve handles`, `edit points saves as custom
geometry`, `set as default shape styles the shapes inserted after it`, `the default
shape round-trips through PowerPoint`, `the slide background menu follows PowerPoint's`,
  `guides round-trip through PowerPoint`, `moved guides are written to p15:sldGuideLst
too`, `removing every guide removes p15:sldGuideLst too`, `guides drag, snap and drag
off` (E2E).

### Picture and texture fill (Slides P3)

- **Model (schema 3):** `ShapeElement.fillImage`, shaped like a page's background picture
  (`src`, `mode` fill, stretch or tile, `tile` size in page px, `transparency` 0–1), drawn
  inside the shape's outline instead of `fill`.
- **The Image or texture menu** (shape toolbar): Insert image (a file; Fill for a shape
  without a picture, a replaced picture keeps its mode), Fill, Stretch or Tile in that
  order (the background's labels and keys; owner decision, 2026-11-21), Transparency,
  Remove. Shapes saved as stretch keep stretch; the agent's `setImageFill` without a mode
  fills too. Textures are made in the fill picker's Texture
  tab (Shades and procedural textures, below); the eight fixed textures this menu had
  (canvas, denim, paper, sand, marble, granite, cork, wood) are gone, and documents that
  use them keep their pictures.
- **Drawing:** an SVG pattern clipped to the outline: covering the shape's box from its
  centre (Fill: `preserveAspectRatio="xMidYMid slice"` in the shape's px), stretched over
  it, or tiled from its top left at the tile size; the canvas, HTML and SVG exports the same.
- **PowerPoint:** `<a:blipFill>` in `spPr` imports as `fillImage` (stretch, or tile with
  its scale; offsets and alignment are approx) and exports through
  `setElementImageFill`, with `alphaModFix` for transparency and the tile's scale; Fill
  is a stretch with a centred `a:srcRect` from the picture's pixel size against the
  shape's box, which reads back as Fill.
- A shape has one fill at a time: choosing a solid colour or a gradient removes a
  picture or pattern fill (a hand-drawn fill stays: the colour is its ink; Hand-drawn fills
  below).
- **Acceptance:** `picture and texture fills round-trip through PowerPoint`, `a picture fill draws as a pattern in the SVG export`, `a solid or
gradient fill replaces a picture or pattern fill`, `a shape picture offers Fill, Stretch
and Tile in that order`, `a shape whose picture fill says fill covers its box`, `a filled
shape picture exports as a centred srcRect crop of its box`.

### Shades and procedural textures (Design, Website & App, Slides)

**Shades** (palette ramps; the idea from uilianks/pxl `shades`, MIT, see NOTICE.md).

- **Maths** (`utils/ramp.ts`, `makeRamp(color, steps)`): 5 to 9 steps (default 7) worked
  out in OKLCH, so the steps are perceptually even. The colour itself is one step, exactly
  (the middle one; with an even count the one just below the middle). Darker steps run
  down to L 0.3 × the colour's L but not below 0.16 (a colour darker than L 0.2: half its
  L), lighter steps up to L 0.97 (a colour lighter than 0.95: 80 % of the way to white),
  in equal OKLCH lightness steps on each side. The hue turns towards cool (OKLCH hue 264,
  blue) in the shadows and towards warm (hue 85, yellow) in the lights, up to 24° at the
  ends, the shorter way round and never past the target. Saturation, the chroma against
  the most sRGB holds at that lightness and hue, rises in the darks (×1.25 at the darkest,
  at most 1) and falls in the lights (×0.35 at the lightest); a grey stays a grey. A step
  is clamped to sRGB by lowering its chroma at the same L and hue (a binary search), then
  written as `#rrggbb`, darkest first.
- **Model:** `ArtboardDocument.ramps?: ColorRamp[]` (`{ base, colors }`, at most 8; a new
  ramp of the same base replaces the old one, the oldest goes first). Elements use the
  steps as plain colours; nothing links an element to a ramp. Kept by the `.glad` file;
  PowerPoint gets the colours the elements use.
- **Colour picker:** under the solid colour, **Make shades from this colour** with a step
  count (5, 7, 9) adds the ramp of the picked colour to the document (one undo step);
  **Shades** lists the document's ramps, one row each, and a step picks that colour.
- **Design panel:** a **Shades** section after the items, before Layout: the document's ramps (a step
  colours the selection: a shape's fill, a text's colour, a line's colour), each with a
  remove button, and **Make shades from the selection** (the selected element's colour;
  disabled with nothing coloured selected).
- **AI:** `makeRamp {color, steps?}` (design catalog, group `format`) adds the ramp and
  answers with its colours in the record (`colors`), darkest first.

**Procedural textures** (the idea from uilianks/loom, MIT, see NOTICE.md: fields on a torus,
so every tile is seamless by construction).

- **Kinds** (10, `textures/index.ts` `TEXTURE_KINDS`): `paper` (paper grain), `fibre`
  (fibrous paper), `concrete`, `linen` (linen and canvas weave), `wood` (wood grain),
  `metal` (brushed metal), `noise` (film grain), `terrazzo`, `halftone` (dots on a
  45° screen), `riso` (risograph grain).
- **Model:** a texture is a tiled picture fill that remembers how it was made:
  `BackgroundImage.texture?: TextureSpec` = `{ kind, seed (integer 0–9999), scale
(0.25–4), contrast (0–1), colors?: [ink, ground], blend: 'normal' | 'multiply' |
'overlay', opacity (0–1), base }`. `src` is the finished tile (a PNG data URL), `mode`
  is `tile` and `tile` is 256 × scale × the design scale px, so every renderer, export and
  importer that knows picture fills draws a texture with no texture code of its own. It
  sits on a shape (`ShapeElement.fillImage`, frames and sections included) or a page
  (`Page.backgroundImage`).
- **Generator** (`textures/procedural.ts`, its own lazy chunk; also synchronous for Node,
  `textureTile(spec, size = 256)`): periodic value noise (lattice indices taken modulo the
  period, an integer number of cells across the tile), fractal sums of it with doubling
  periods, periodic cells (jittered points on a wrapped grid, the nearest of the 3 × 3
  neighbours), ridged noise and wrapped strokes; every field is a function of the tile
  coordinates on a torus, so the left column continues the right one and the top row the
  bottom one. A field gives each pixel a mark strength m in 0–1; contrast scales it
  (m × 2 × contrast, clamped). The colour of a mark is mix(ground, ink, m) (absent
  `colors`: white to black, "tinted", so the blend tints it with `base`). The result is
  mix(base, blend(base, mark), opacity), with blend normal (the mark), multiply or
  overlay (the W3C formulas). `base` is the shape's solid fill or the page's colour when
  the texture is made (white for a gradient); `transparent` gives a translucent tile, the
  blend ignored: tinted marks are black at alpha m × opacity, two colours are the mark
  colour at alpha opacity. m is quantised to 16 levels and the tile is a
  4-bit indexed PNG (`tRNS` when translucent) at level 9, small and compressible
  (under 48 KB at 256 px for every kind). The same spec gives the same bytes; tiles are
  cached by spec.
- **Drawing:** as any tiled picture fill: an SVG pattern in the shape's outline, the page's
  CSS background; PNG, PDF, thumbnails and the video export draw the same markup.
- **PowerPoint:** `<a:blipFill>` with `<a:tile>` at the tile's scale (Picture and texture
  fill); `texture` is not written, so a texture comes back as a tiled picture of the
  same size and pixels.
- **HTML export:** a page's texture is its CSS `background-image` (the PNG data URL) with
  `background-repeat: repeat` and `background-size` the tile size; a rectangle with a
  texture (no shadow) is a CSS-tiled `<div data-fill-tile>` in its box (its SVG keeps only
  the outline); other outlines keep the SVG pattern. No script is added.
- **The fill picker's Texture tab** (shape fill and page background; `pickers/
TexturePicker.svelte`): the ten kinds as live thumbnails drawn with the current
  settings, then **Colours** (Tint, from the fill, or Two colours with Ink and Ground and
  the colour picker for the one chosen), **Blend** (Normal, Multiply, Overlay), sliders
  for **Scale**, **Contrast** and **Opacity**, **Shuffle** (a new seed) and **Remove
  texture**. Opening the tab makes paper grain with the defaults (seed 1, scale 1, contrast
  0.5, tinted, multiply, opacity 0.6); choosing another kind keeps the other settings;
  Two colours switches to normal at opacity 1, with the ground the fill and the ink its
  darkest shade, and Tint back to multiply at 0.6. A slider drag is one undo step. On a
  page the texture is the background picture; another fill tab removes the texture.
- **Stylepick's ground textures** (`deco: 'texture'`, stylepick.md 5.8.7) stay the small
  SVG tiles in a colour role; their marks are drawn again one tile away on every side,
  so they are seamless too.
- **Acceptance** (`utils/ramp.test.ts`, `textures/procedural.test.ts`,
  `pptx-artboard/tests/fills.test.ts`, `export/html/html.test.ts`): `a ramp's lightness
rises step by step`, `a ramp keeps the colour itself as its middle step`, `shadows turn
cool and lights warm`, `ramp steps stay in the sRGB gamut`, `the darks are more saturated
than the lights`, `every texture tiles seamlessly left to right and top to bottom`,
  `a texture is the same for the same seed and differs for another`, `a texture tile is a
small indexed PNG`, `a translucent base gives a translucent tile`, `a texture fill
round-trips through PowerPoint as a tiled picture at its scale`, `a texture exports to
HTML as a CSS-tiled background with no script`, `makeRamp adds a ramp and answers with
its colours`.

### Pattern fill, group fill and bevel (Slides P3)

- **Pattern fill (schema 3):** `ShapeElement.fillPattern` (`preset`, PowerPoint's
  `ST_PresetPatternVal`, `fg`, `bg`), drawn instead of `fill`, which keeps the foreground.
  An SVG pattern of the preset's 8 × 8 cell (`utils/patterns.ts`, the masks the slide
  renderer uses) at 12 px, PowerPoint's 8 device pixels at 96 dpi; the SVG export the same.
- **The Fill color popover** (shape toolbar) has Solid, Gradient and Pattern: PowerPoint's
  48 patterns in its order, then Foreground or Background and the colour picker for it. A
  pattern replaces a picture fill; a solid or gradient colour replaces the pattern.
- **Group fill:** a shape with `<a:grpFill/>` takes its group's fill on import (the engine
  resolves it); a group is written without a fill, each child with its own.
- **Bevel (schema 3, approx):** `ShapeElement.bevel` (`width`, `height` in px, `preset`,
  PowerPoint's `ST_BevelPresetType`), drawn as a band of the bevel's width inside the
  outline, lit from the top left and shaded to the bottom right; the import report says
  `shape.bevel`. Every preset draws the same band.
- **PowerPoint:** `<a:pattFill prst>` with `fgClr` and `bgClr` both ways; `<a:sp3d><a:bevelT
w h prst>` both ways (written with a straight-on `scene3d`).
- **Acceptance:** `pattern fills round-trip through PowerPoint in their two colours`, `a
shape with <a:grpFill/> takes its group's fill`, `a top bevel draws as a lighting
gradient and round-trips`, `a pattern fill draws PowerPoint's 8 × 8 cell in its two
colours`, `the fill popover sets a pattern fill` (E2E).

### Hand-drawn fills and the two-pass outline (B4, 2026-12-02)

Sketchy fills in the spirit of hand-drawn diagram tools, drawn by our own code
(`utils/sketchFill.ts`, pure, no DOM; no library, no copied code), and a second pass for the
`hand-drawn` line kind.

- **Model (shapes):** `ShapeElement.fillSketch?: SketchFill` = `{ style, angle?, gap?,
width?, roughness? }`, drawn instead of the fill; `fill` stays and is its colour (a solid
  colour; a gradient's first stop; `transparent` or `none` draws nothing). Styles
  (`SKETCH_FILL_STYLES`): `hachure` (parallel strokes), `cross-hatch` (two sets at right
  angles), `zigzag` (one stroke going back and forth across the shape, each leg from one
  row's end to the next row's other end) and `dots` (a staggered grid of round dots).
  Parameters, defaults and ranges (`SKETCH_DEFAULTS`; out of range is clamped, not a
  number is the default): `angle` −41° (degrees clockwise from the x axis, any value, taken
  modulo 180), `gap` 8 px (2–100, between rows), `width` 1.5 px (0.25–20, the stroke
  width; a dot's diameter is twice it), `roughness` 0.5 (0–1: 0 is ruler-straight, 1 the
  most wobble).
- **Geometry:** the outline in the element's px (the filled outline, its fill rule
  honoured: nonzero, or even-odd for `fillRule: 'evenodd'`) is turned by −angle and cut by
  rows `gap` apart, centred on the shape (a shape thinner than the gap gets one row through
  its middle); each inside stretch longer than the width is a stroke, shortened by half
  the width at each end (so a 3 px stretch under a 2 px pen is still a stroke). With
  roughness r, each stroke's ends move along it by up to
  ±0.25 × r × gap and across it by up to ±0.15 × r × gap, and it bows by up to
  r × min(0.4 × gap, 1 + 0.02 × length) at its middle (a half sine). Cross-hatch adds the
  rows at angle + 90°; zigzag chains a row's stretch to the next row's overlapping stretch,
  unless the leg between them would cross the outline or pass through one of its corners (a
  hole the rows missed): then each row starts a chain of its own (`a zigzag leg through two
corners of a hole is not drawn across it`);
  dots sit on the rows every `gap`, every other row shifted by half a gap, kept when their
  centre is inside, moved by up to ±0.15 × r × gap, their radius varying by up to 15 % × r.
  At most 1,000 rows, 20,000 dots and 4,000 strokes or legs (a cross-hatch's two sets
  together; a stroke has at most 25 samples, so a fill stays under about 220,000 points):
  the strokes, and the dots' grid places (rows × columns), are counted before any is drawn,
  and a smaller gap widens to fit (a comb of a thousand teeth gets fewer, wider-spaced rows,
  not a million strokes; a 100,000 × 1 px strip gets 20,000 dots, not 50,000).
  Each stroke, leg or dot is one filled piece (a ribbon with round ends, or a ring), so no
  piece crosses itself and PowerPoint fills it the same way (Drawn and compound lines,
  One geometry module).
- **Determinism and cache:** the noise is the drawn lines' PRNG seeded from the element id
  (`hashId(id + ':fill')`); numbers are rounded to 0.01 px. The same element renders byte for
  byte the same; the geometry is cached per element, only its latest (id, then outline, rule,
  fill parameters; the last 500 elements), so a slider drag does not keep a drawing per value.
- **Every renderer draws the same pieces,** painted in the fill colour (`drawnSvg`): the
  canvas, rail, thumbnails, PNG, PDF and HTML (ShapeBody), the SVG export, and PowerPoint.
  The colour is written as `#rrggbb` or `#rrggbbaa` (`sketchColor`; an `rgba()` fill keeps
  its alpha in PowerPoint too). Under the outline: the plain or drawn stroke draws over the
  strokes; a preset's shaded faces (a cube's) and its bevel draw over them as on a plain fill,
  in the SVG export too. A picture, texture, pattern or shader fill wins over a hand-drawn one
  (the SVG export draws a shader background at rest, as PowerPoint does: `withShaderStills`).
  The video compositor does not stroke a
  sketch-filled shape itself (it is not a plain shape); a Word page puts it in the page
  picture.
- **PowerPoint (lossy, the drawn lines' fallback):** the shape is written with no fill and
  the strokes as one freeform (`a:custGeom`, one `a:path` per piece) in the fill colour, no
  outline, grouped with the shape (and its drawn outline, if any): fill pieces, shape,
  outline, in that order. Over 6000 points the freeform is simplified as a drawn line is;
  it keeps every stroke and dot (a ring keeps at least four points: a dot becomes a diamond,
  never a line that would vanish), so a dense fill (up to 4,000 strokes or 20,000 dots)
  may stay over 6000 points. The groups go into the slide as written and the slide is parsed
  once at its end, so a slide of many sketch-filled shapes takes time in proportion to them.
  A reimported freeform whose path runs past the `.glad` limit of 20,000 characters falls
  back to its box (design-slides-more.md). The shape's shadow and glow stay on the
  unfilled shape, so PowerPoint draws them round its outline only, not under the strokes
  (approx; the canvas shadows the strokes too). Import brings back a group of the shape and a freeform; `fillSketch` is not recovered.
- **The fill picker** (shape Fill color popover): a fifth tab, **Sketch**, after Texture.
  Opening it makes a hachure fill with the defaults (the fill stays the colour; a gradient
  becomes its first stop and a fill with no colour becomes `#1f232d`, `SKETCH_INK`, so the
  strokes show; with several shapes selected, each shape's own: `sketchInk`). With several
  shapes selected, every one without a hand-drawn fill gets the one shown (the first
  shape's, or the defaults), and a shape that has one keeps its own (`the Sketch tab gives
the shapes without a hand-drawn fill one, when the first has one`). It shows
  the four styles as buttons drawn with the real geometry (Hachure, Cross-hatch, Zigzag,
  Dots), sliders for **Angle** (−90° to 90°; a stored angle shows folded into that range,
  the same rows), **Gap** (2–100 px, the model's range), **Line width**
  (0.5–8 px) and **Roughness** (0–100 %), then the colour picker for the fill colour. A
  slider drag is one undo step. Another tab removes the hand-drawn fill, as a solid colour
  keeps it; a pattern, texture or picture fill removes it.
- **Two-pass outline:** `strokePasses?: 2` on shapes and lines (absent: one). With
  `strokeKind: 'hand-drawn'`, the line is drawn twice along the same path, the second pass
  with its own seed (`hashId(id + ':pass2')`), so it wanders, overshoots and starts
  elsewhere: the double sketchy outline of hand-drawn diagrams. Other kinds ignore it;
  dashes and compound bands apply to both passes. Every renderer and PowerPoint (one
  freeform with both passes' pieces) follow, since they draw from `drawnGeometry`.
- **Picking it:** the Line kind list (Border popover, line toolbar) has **Hand-drawn, two
  passes** after Hand-drawn: it sets `strokeKind: 'hand-drawn'` and `strokePasses: 2`;
  every other choice removes `strokePasses`.
- **Agents:** `updateElement` and `addElement` take `fillSketch` (an object as above, or
  `null` to remove it; on a shape), `strokeKind` (a kind, or `null` for a plain stroke) and
  `strokePasses` (1 or 2; dropped unless the element's kind ends up `hand-drawn`), on
  shapes and lines (agent-editors.md, Fields). They are in the
  `guide elements` field list, not in the tool schemas, so the manifest does not grow.
- **Stylepick:** a lines option may name `fillSketch` (a style); the `sketchy` option does
  (`hachure`), so the nine styles that start from it (the doodle styles among them) fill
  their accent shapes with hachure (stylepick.md 5.8.5).
- **Acceptance** (`utils/sketchFill.test.ts`, `utils/drawn.test.ts`,
  `export/svg.test.ts`, `pptx-artboard/tests/sketch-fill.test.ts`,
  `agent/stroke-fields.test.ts`, `components/toolbar/element-controls.test.ts`,
  `components/pickers/pickers.test.ts`):
  `a sketch fill is the same for the same element id and differs for another`, `hachure
strokes run at the angle, gap apart, inside the outline`, `cross-hatch draws two sets at
right angles`, `zigzag legs join one row's end to the next row's other end`, `dots sit inside
the outline on a staggered grid`, `roughness 0 draws straight strokes`, `an even-odd outline
leaves its hole empty`, `sketch parameters are clamped`, `a two-pass hand-drawn line draws its
first pass as one pass does, and a second pass`, `a sketch fill exports to SVG as pieces in
the fill colour under the outline`, `a sketch fill exports to PowerPoint as a freeform grouped
with an unfilled shape`, `updateElement sets and removes fillSketch, strokeKind and
strokePasses`, `the Line kind list sets two passes`, `the Sketch tab makes a hachure fill, picks
a style, and another tab removes it`, `the colour is the fill: a solid colour, a gradient first
stop, nothing for none`, `a fill keeps to 4,000 strokes: a comb of 1,000 teeth widens its
gap`, `the Sketch tab gives each selected shape a solid colour of its own, so it draws`,
  `a thin, very wide shape keeps to 20,000 dots`, `the cache keeps one geometry per element: a
slider drag does not pile them up`, `zigzag legs never cross a hole: rows that miss it are not
joined across it`, `a shape a little wider than the pen keeps its stroke`, `a translucent rgb()
ink is written as hex with its alpha, so every export reads it`, `a dense dot fill over the
point budget keeps every dot`, `a translucent rgb() ink keeps its colour and alpha in
PowerPoint`, `a slide of sketch-filled shapes is reparsed as often for 40 shapes as for 4`,
  `a sketch-filled preset keeps its shaded faces, as on the canvas`, `a shader background wins
over a hand-drawn fill in the SVG export, as on the canvas`, `a hand-drawn fill keeps a key it
does not define; a malformed one is dropped`.

### Themes (Slides P3)

- **No Themes button** (owner decision, 2026-11-21): the deck's page toolbar has no Themes
  gallery; like the other three artboard editors it has only **Colors**. The gallery
  duplicated Colors › Try a palette and did nothing visible on template-made decks, whose
  colours and fonts are not the theme's slots and families.
- **`doc.theme` stays as data** (12 colour slots, heading and body fonts): PPTX export writes
  it as the PowerPoint theme, and the theme colour grid, WordArt, Shape Styles and the text
  panel's heading and body fonts read it (`themeOf`, Office's when a deck has none).
- **The theme follows Colors** (owner decision, 2026-11-21; `mapThemeColors` in
  `utils/theme.ts`), in the same undo step as the slides: a palette applied from Colors
  (Whole design or Accents only), Shuffle and the agent's `restyle_design` palette map the theme's accent slots (accent1–6) with
  the same colour mapping as the slides; a swatch edit moves every theme slot of the colour
  it replaces. Slots are stored opaque. A deck without a theme starts from Office's once one
  of its slots moves; other kinds keep none. Fonts do not follow: they change with the font
  tools.
- **The agent's `applyTheme`** (one undo step, `applyTheme` in `utils/theme.ts`) keeps the
  eight built-in themes (Office, Ocean, Sunset, Forest, Berry, Terracotta, Royal, Earth),
  each a colour scheme and a heading and body font pair (Office keeps PowerPoint's Calibri
  Light and Calibri; the others use self-hosted families). It sets
  `doc.theme` and, on every slide and master page: each colour equal to one of the old
  theme's slots becomes the new theme's colour for that slot; text in the old heading
  font, and title placeholders, take the new heading font; text in the old body font,
  and the other placeholders, the new body font. Tables (text, borders, cell fills and
  runs), charts (series, points, chart area), pattern fills, glows, bullet colours and
  run highlights follow too, as they do in Recolor. Other colours and
  fonts stay.
- **PowerPoint:** the slide master's theme part (`clrScheme` and `fontScheme`'s Latin
  fonts) imports as `doc.theme`; the colour scheme's name is read unescaped, as text.
  Export writes `doc.theme` into the new deck's theme;
  saving onto the original rewrites the masters' theme parts only when the theme
  changed (`patchThemeXml`).
- **Acceptance:** `a deck's page toolbar has Colors and no Themes button`, `a palette from
Colors moves the deck theme accents with the slides, and undo restores both`, `Shuffle moves
the deck theme accents with the slides`, `restyle with a palette moves the deck theme accents`, `a swatch change of a theme colour moves that theme
slot`, `the deck theme follows a recolour: the matching slots only, the fonts stay`, `a deck
without a theme starts from Office's when a theme colour moves; a design gets none`, `a theme
recolours theme colours and swaps theme fonts on every
slide`, `a theme recolours tables, charts, pattern fills, bullets, glows and highlights`, `the deck theme round-trips through PowerPoint`, `saving keeps the theme part
unless the theme changed`, `a colour scheme name with an ampersand keeps its spelling
through saves`.

### Convert to outlines

Decision 2026-12-31. A text box becomes shapes of its letters, to fill with a picture, to draw on
stroke by stroke, to morph, or to look the same where its font is missing.

- **Where:** the text's right-click menu, and the op `textToOutlines {id}` for the assistant, the
  CLI and MCP. One undo step; the text is no longer text, so nothing converts by itself.
- **What it makes:** one shape, or a group of one shape for each text colour, in the text's place,
  with its id, name, role, link, turn, opacity, outline, shadow, glow, time on the scene and
  places at other widths. Its
  animations stay, except those that play letter by letter, word by word or by paragraph.
- **How:** `fonts/glyph-outlines.ts` lays the text out with the suite's fontkit from the font files
  an export carries; the SVG editor's Convert to outlines uses the same module. In the app the
  lines are where the page breaks them; the CLI breaks them by the fonts' widths, which can differ
  from a browser's by a word in a full line.
- **What stays text,** with the reason: warped, vertical and justified text; underlined, struck,
  highlighted, raised or lowered text; text that mixes writing directions; a page number, a date
  or a calculated text; a font whose file cannot be read. In the CLI also lists, columns and boxes
  with more than one size.
- Size budget: 450 source lines, without tests and the module taken from the SVG editor.
- Acceptance: (`text/text-shapes.test.ts`) `a text becomes one shape where its letters were`, `each
colour is a shape of its own in a group`, `a turned text keeps its place`, `a right-to-left line begins at its right`, `the role and the other widths stay`, `letter effects go and
the others stay`, `what cannot be outlined says why`; (`agent/outline-ops.test.ts`)
  `textToOutlines replaces the text, and refuses one changed in the same batch`;
  (`packages/cli/tests/design-outlines.test.ts`) `the CLI turns a text into shapes`; E2E
  (`e2e/web/text-outlines.spec.ts`) `outlined text covers what the text covered`.

### WordArt (Slides P3)

- **Twelve WordArt styles** (`text/wordArt.ts`): fill, outline and shadow combinations in
  the deck's theme colours (Dark 1, Light 1, Dark 2 and the accents, with tints and
  shades), PowerPoint's gallery as far as text boxes draw it; the outline and shadow
  follow the text size. Gradient text fills, bevels, glow and reflection on text are
  not part of them.
- **Insert › WordArt** (the Text panel) adds "Your text here" in the heading font at
  80 px, centred, in the chosen style, ready to type over. **WordArt Styles** (the text
  toolbar) restyles the selected boxes: the colour replaces the runs' own.
- **PowerPoint:** the box's outline is every run's `<a:ln>` and its shadow the box's
  `outerShdw`, both ways (an outline all runs share imports as the box's).
- **Text warp:** `TextElement.warp` (`preset`, PowerPoint's `prstTxWarp` name, and its
  `adj`; schema 3). Arch up, arch down, circle (and their pour forms), wave 1, wave 2,
  wave 4 and double wave draw the text along their line, stretched over it (an SVG
  `textPath`; `text/warp.ts`), on the canvas and in the SVG export; the in-place editor
  shows the text unwarped. The 28 envelope presets (plain, stop, triangles, chevrons,
  rings, curves, cans, inflates, deflates, fades, slants, cascades) stretch each
  paragraph over the box's width between the preset's top and bottom lines
  (ECMA-376's presetTextWarpDefinitions, `data/ooxml-warps.ts`), glyph by glyph: each
  glyph is scaled to the band's height at its middle and slanted with it (approx: its
  sides stay straight). Paragraphs share a band from top to bottom; a preset with
  several bands (deflate-inflate, deflate-inflate-deflate, Button: Pour) gives the
  paragraphs to them in turn, so fewer paragraphs than bands leave the last bands empty;
  a band's text spans the band's own width (Button: Pour's middle band is narrower).
  Button sets its paragraphs on its three lines in turn (top arc, middle, bottom arc;
  further paragraphs join the last), glyph by glyph: each glyph turns with its line and
  keeps its size, the text stretched over the line; the top arc's glyphs hang from it,
  the bottom arc's stand on it (approx). Text Effects ›
  Transform (text toolbar) offers PowerPoint's warp gallery, each warp previewed by its
  lines, and No Transform. `<a:prstTxWarp>` imports and exports both ways; a warped box
  keeps its size.
- **Letter case.** Warped text shows uppercase, lowercase and capitalize as other text does, on
  the canvas and in the SVG export (`WordArt draws lowercase and capitalize as other text does,
along a path and in an envelope`, `warp.test.ts`).
- **Right-to-left text.** An envelope places its letters one by one, so it orders them itself:
  Hebrew and Arabic from the right, numbers and Latin words in them from the left (`Hebrew in an
envelope reads from the right, its numbers from the left`). Arabic letters do not join there.
- **Acceptance:** `twelve WordArt styles combine fill, outline and shadow in theme
colours`, `a WordArt style restyles the whole box`, `a WordArt outline and shadow
round-trip through PowerPoint`, `arches, circles and waves draw along their path`,
  `a warped box draws its text on a textPath in the SVG export`, `WordArt warps
round-trip through PowerPoint`, `envelope warps stretch each glyph between the preset's
lines`, `the button sets its paragraphs on its three lines`, `the poured button keeps
each band's text inside the band`, `an envelope warp exports its glyphs, each with its
own transform`, `the
Transform gallery warps WordArt` (E2E).

### Shape Styles (Slides P3)

- **Model:** `ArtboardDocument.theme` (schema 3): the deck's colour scheme (`dk1`, `lt1`,
  `dk2`, `lt2`, `accent1`–`accent6`, `hlink`, `folHlink`) and fonts (`major` for headings,
  `minor` for body text); absent = Office's (`utils/theme.ts`).
- **The Shape Styles gallery** (shape toolbar): seven styles (colored outline, colored
  fill, colored fill with a light outline, subtle, moderate (a gradient), intense (a thick
  light outline and a shadow), dashed outline) in Dark 1 and the six accents of the
  deck's theme. A style replaces the shape's fill, outline and shadow
  (`utils/shapeStyles.ts`).
- **Acceptance:** `shape styles combine theme fills and outlines, dashed included`, `a
style replaces the fill, outline and shadow`.

### Gradient variations (Slides P3)

- **The colour picker's Gradient tab** (fills that take a gradient) shows PowerPoint's
  Light and Dark Variations of the colour it opened with, each in four directions (down,
  right, up, left): a light variation runs from a 60 % tint to the colour, a dark one
  from the colour to a 50 % shade (`gradientVariation` in `utils/fills.ts`).
- **Acceptance:** `gradient variations run light and dark in four directions`.

### Shape outline (Slides P3)

- **Model (schema 3, shapes):** `strokeGradient` (a `GradientFill`; `stroke` keeps its
  first stop for what draws one colour), `strokeCap` (`flat`, `round`, `square`),
  `strokeJoin` (`round`, `bevel`, `miter`; round when absent) and `strokeCompound`
  (`dbl`, `thickThin`, `thinThick`, `tri`; single when absent).
- **The Border popover** (shape toolbar): colour or gradient, width, dash, and
  PowerPoint's Compound type, Cap type and Join type.
- **Dash lengths:** `strokeDash?: { preset, values }` on shapes and lines is PowerPoint's
  dash, `values` in stroke widths (`dash` is `[4, 3]`); it wins over `strokeStyle`. The
  renderers read `values`, so the file reader (`gladoffice-file.ts`) keeps only that form: a
  preset's name alone (`"dash"`) reads as the preset's object, an unknown name as `dash`, and
  anything else that is not `{ preset, values }` with non-negative lengths is dropped, so a
  file never crashes the canvas. The template validator rejects the same values as an error.
  Acceptance: `a dash named by a string reads as the object form, a user file never crashes
the canvas`, `a well-formed dash stays as written; anything else is dropped`
  (`export/gladoffice-file.test.ts`), `a dash is an object with a preset and lengths, never a
bare word` (`packages/templates/src/roles-validate.test.ts`).
- **Drawing:** a gradient outline paints the stroke with the gradient; caps and joins are
  SVG's; a compound line is the stroke cut into PowerPoint's bands by a mask (double: two
  thirds, triple: three fifths; thick-thin and thin-thick draw as double, approx).
- **PowerPoint:** `<a:ln>` with `<a:gradFill>`, `cap`, `<a:round>`/`<a:bevel>`/`<a:miter>`
  and `cmpd` import and export as these. Lines and connectors take `strokeCompound` too
  (template-semantics.md, Visual styles), and their `cmpd` round-trips the same way.
- **Acceptance:** `gradient outlines round-trip through PowerPoint`, `compound, cap and
join round-trip through PowerPoint`.

### Stroke fade (video gaps, 2026-11-18)

A shape's `strokeFade` (0–1, absent or 0: none) fades its stroke out over that share of
its length at its end, as a light beam or a rainbow band thins out (an arc with
`strokeFade: 0.3` is solid for its first 70 % and fades to nothing over the rest).

- **Where:** the stroked outline (a preset's own line, such as an arc's, else the outline)
  when it is one piece, plain (no `strokeKind`, no `strokeCompound`) and has a width;
  otherwise the field is ignored. Values outside 0–1 or not numbers count as none
  (`strokeFadeOf`, utils/stroke-fade.ts), so a file needs no check on load.
- **How:** the stroke is masked: everything shows except the faded stretch, cut into 24
  slices along the path (dashes of the path in page px). Each slice runs from its start to
  the stroke's end, so they stack and no two meet edge to edge (antialiased edges side by
  side leave seams): past the k-th start k/24 is hidden, and the last slice hides the rest
  with the stroke's end cap. One module gives the slices (`fadeCuts`, utils/fade-cuts.ts) to
  every renderer: the canvas (ShapeBody: an SVG mask, so the rail, thumbnails, PNG, PDF and
  the HTML export draw it too), the SVG export (the same mask) and the video compositor (the
  slices cut with `destination-out` after the stroke, the fill drawn under it). Draw on
  still draws the stroke along its length under the mask.
- **Editor control** (owner decision 2026-11-18): Fade at end in a shape's Border popover,
  a percentage 0–100 (0, the default, removes the field), one undo step; the design ops
  set it too (agent-editors.md, Fields). An arc's `startAngle`/`endAngle` have no field:
  the shape controls show no adjust numbers, and the arc's handles change them. Acceptance
  (`components/toolbar/ShapeControls.test.ts`): `Fade at end sets strokeFade and 0
removes it`.
- **PowerPoint:** a line has no fade along its length; the stroke is written solid (lossy).
- **Acceptance:** `an arc's stroke fades out over its last part`, `the SVG export masks a
faded stroke`, `the compositor fades a stroke as the canvas does`.

### Drawn and compound lines (stylepick step 3)

The renderers for the fields of template-semantics.md › Visual styles: `strokeKind` with
`strokeParams` on shapes and lines (connectors included), and `strokeCompound` on lines.

- **Compound lines:** a line or connector with `strokeCompound` draws as a shape's
  outline does (Shape outline above): the stroke cut into bands by a mask
  (`compoundBands`), arrowheads and other ends plain.
- **One geometry module:** `utils/drawn.ts` (pure, no DOM) turns the stroke's path in the
  element's px (a line's segment between its ends, a connector's route, a shape's outline
  or its preset's own line, a custom `path` with open curves; curves flattened), the kind,
  the parameters, the width and the element id into filled pieces painted in the stroke
  colour, each piece one `<path>` with the nonzero rule. Every renderer uses it: the
  canvas, the slide rail, thumbnails, PNG, PDF and HTML (all the Svelte renderer), the
  SVG export and the PowerPoint export, so they look the same. The plain stroke is not
  drawn then; fill, line ends, shadow and effects are unchanged. A gradient outline draws
  in `stroke` (its first stop). Without `strokeKind` every renderer writes exactly what it
  wrote before.
- **Parameters** (each 0–1; absent `strokeParams`: the kind's defaults below):
  `wobble` how far the path wanders from where it should run (up to about half the width
  plus 2 px, in long waves); `pressure` how much the width swells and thins along the
  line; `grain` the texture: rough edges, breaks, specks of paper showing, and yarn's
  twist (more grain, tighter twist); `taper` how far brush, woodcut and crayon narrow to
  their ends (other kinds ignore it); `segment` the stitch length relative to the width,
  stitch only: `width × (1 + 11 × segment)`, 0 a continuous thread. The realistic kinds
  below read the same five numbers their own way (Realistic kinds).
- **Kinds** (defaults as wobble, pressure, grain, taper, segment):
  - `hand-drawn` (0.5, 0.3, 0, 0, 0): one pen line, round ends, wandering in long waves,
    the width varying a little; the ends overshoot slightly, and a closed outline does
    not close exactly: its end runs past its start, a little outside it.
  - `yarn` (0.3, 0.2, 0.5, 0, 0): a twisted soft strand: slanted plies parted by thin
    diagonal grooves; grain sets how tight the twist is, wobble makes the plies uneven and
    the strand wander.
  - `stitch` (0.2, 0, 0, 0, 0.3): a running stitch: stitches of the segment's length with
    gaps of about two thirds of it, each a little tilted and fuller in the middle; a closed
    outline fits a whole number of stitches. Segment 0: one continuous thread.
  - `chalk` (0.2, 0.3, 0.6, 0, 0): a dry stick: jagged edges, short breaks and specks of
    paper inside the line, all from grain; blunt ends.
  - `woodcut` (0.3, 0.6, 0.4, 0.6, 0): carved: straight-cut facets along each edge, chips
    notched into them (grain), the width stepping with pressure, ends cut to points (taper).
  - `brush` (0.2, 0.7, 0.2, 0.7, 0): an ink stroke whose width swells and thins with
    pressure, tapered ends (the end longer than the start), dry-brush streaks in the tail
    (grain).
  - `crayon` (0.2, 0.3, 0.6, 0.3, 0): waxy: finely rough edges, small streaks of paper
    tooth along the line (grain), slightly translucent (85 %), ends narrowed by taper.
- **Realistic kinds** (owner decision, 2026-10-20): sixteen kinds that look like real
  thread, cord and hardware lying on the page, drawn in layers of shading from the one
  stroke colour. The width is the thread's or cord's thickness (a bead's diameter, a
  link's wire); some kinds draw wider than it, by their footprint (`DRAWN_FOOTPRINT`,
  × width: 1 for the seven kinds above). Defaults as wobble, pressure, grain, taper,
  segment; footprint last:
  - `machine-stitch` (0.05, 0.3, 0.4, 0.2, 0.22; 1): a lockstitch: even short stitches
    with a needle hole at each end and a fine twist.
  - `sashiko` (0.4, 0.2, 0.3, 0.35, 0.4; 1.6): a hand running stitch: long stitches and
    gaps of uneven length, each a little higher or lower, soft fuzzy cotton.
  - `back-stitch` (0.15, 0.3, 0.4, 0.3, 0.28; 1.4): stitches end to end sharing their
    holes, a continuous line pinched where they meet.
  - `darning` (0.15, 0.3, 0.3, 0.25, 0.3; 7.2): a woven band: warp threads across it in
    the stroke colour, five weft rows along it in the tint, over and under in turn;
    `segment` sets how far apart the warps are, `width × (1 + segment)`.
  - `topstitch` (0.05, 0.35, 0.6, 0.2, 0.2; 6.2): denim topstitching: two parallel rows
    of heavy twisted stitches.
  - `saddle-stitch` (0.05, 0.4, 0.2, 0.2, 0.18; 1.6): waxed, slanted stitches over
    slanted diamond punch holes, as on leather.
  - `stem-stitch` (0.15, 0.3, 0.1, 0.3, 0.3; 1.6): three-strand floss, each slanted
    stitch overlapping half the one before: it reads as a twisted cord.
  - `cross-stitch` (0.1, 0.3, 0.2, 0.25, 0.33; 4.6): separate crosses of two-strand
    floss, the top arm over the bottom one; `segment` sets the cross's size.
  - `blanket-stitch` (0.1, 0.3, 0.3, 0.25, 0.2; 5.2): a thread along the edge with legs
    into the inside (left of the path's direction; on a closed outline always inward),
    the edge thread over the legs' tops; legs shorten where the outline turns tightly
    inwards so they never cross.
  - `jute` (0.3, 0.4, 0.8, 0, 0.4; 2.4): three-ply rope, mottled and hairy.
  - `cotton-cord` (0.15, 0.4, 0.15, 0, 0.55; 2.2): soft three-ply rope with round plies
    and few hairs.
  - `braid` (0.1, 0.35, 0.15, 0, 0.2; 2.2): a flat herringbone braid with flecks in the
    tint.
  - `wire` (0.5, 0.7, 0, 0, 0; 1.5): metal wire: a hard specular line, a cast shadow,
    slight kinks (wobble).
  - `beads` (0.05, 0.5, 0, 0, 0.1; 1.3): round beads on a string, the width their
    diameter, cycling through the stroke colour, its tint and its shade; `segment` sets
    the gap between beads.
  - `chain` (0, 0.5, 0, 0, 0.4; 4.6): face-on and edge-on links in turn, the width the
    links' wire; `segment` sets the link length, `width × (4 + 4 × segment)`.
  - `zipper` (0, 0.4, 0.3, 0, 0.3; 6.8): a tape in the shade with two interlocking rows
    of teeth in the stroke colour; `segment` sets the tooth pitch,
    `width × (1 + 2 × segment)`.

  Their parameters: `segment` is the repeat: a stitch's length
  `width × (2 + 8 × segment)` (the stitch kinds; blanket stitch its leg spacing), a
  rope's or braid's lay pitch `width × (0.6 + 1.2 × segment)`, and as listed above for
  darning, beads, chain and zipper; `wobble` the hand's irregularity (stitch length,
  angle and height, a rope's wander, a wire's kinks; machine-made kinds default low);
  `grain` the fibre texture (hairs, fuzz, mottling, twist-mark contrast); `pressure` how
  far the line stands off the page: the shadow's offset
  `(0.3, 0.45) × width × (0.5 + pressure)` and its alpha `0.12 + 0.24 × pressure`;
  `taper` how much a stitch's thread narrows where it enters the cloth (stitch kinds
  only).

- **Layers:** the geometry is a list of layers, `{ tone, alpha, pieces, paths }`,
  painted in order (a tone may come back: a cross's top arm, darning's over-crossings
  and stem stitch's second family are later layers). Tones are mixed from the stroke
  colour when painting, never stored: `body` the stroke colour, `shade` 42 % of the way
  to black, `tint` 55 % of the way to white, `shadow` and `hole` black, `highlight`
  white. Body and tint are always opaque; shadows, holes, highlights and twist marks are
  translucent (alpha below 1), a rope's dark core and plies are opaque shade. The seven
  kinds above are one opaque body layer, drawn byte for byte as before.
- **No overlap in translucent layers:** PowerPoint fills each piece on its own, so two
  overlapping pieces of a translucent layer would darken twice. Translucent shapes are
  built not to touch: a stitch's shadow, holes and highlights stay inside its own
  stretch; a continuous line's shadow (back stitch, stem stitch, darning, ropes, braid,
  wire, zipper tape) is one silhouette band per run; a cross's shadow is one cross
  outline; where shapes interlock their shadows are separate layers (blanket stitch's
  edge band and its legs, a chain's edge-on and face-on links, a zipper's tape and
  teeth), each layer free of overlaps. Bands built at different heights (darning's weft
  rows, the zipper tape's weave) are apart by construction. A last check drops any piece
  of a translucent layer that would still overlap an earlier one (in practice a few at
  tight corners). No polygon library.
- **Light** comes from the top left of the page and does not turn with the element: the
  shadow falls to the bottom right and highlights face the top left whatever the
  element's rotation and flips (the geometry is computed in the element's own space with
  the light turned back by its rotation and flips; the rotation is rounded to whole
  degrees). A group's own rotation is not taken into account.
- **Level of detail** depends on the width only: below 1.6 px only the opaque layers
  (body, tint, opaque shade); below 2.6 px those and the shadow; from 2.6 px everything
  (holes, twist marks, highlights, hairs).
- **Corners:** stitches are straight chords between their holes, so corners need
  nothing; the band-like kinds (ropes, braid, darning, topstitch, blanket stitch, cross
  stitch, zipper, chain) round the path's corners to at least half their footprint so
  their plies and teeth never fold. Closed outlines fit a whole number of stitches,
  crosses, beads, links (an even number) and teeth; ropes, braid and wire match their
  lay and kinks at the seam. Open lines start and end on a whole stitch or repeat.
- **Selection** stays the element's box; a drawing may reach past it (the canvas does
  not clip it).
- **Widths:** each kind is drawn for 1–12 px (any width works; the realistic kinds up
  to 16 px). Specks, streaks and
  grooves need room: below 2.5 px a line shows its texture through its edges and breaks
  only.
- **Dashes:** `strokeStyle` stays the dash pattern. A drawn line's dashes follow its
  width: `dashed` dashes of `3w + 4` with gaps of `2w + 3`, `dash-dot` the same dash, a
  dot and gaps of `1.5w + 2`, `dotted` round dots of diameter `w` every `2w + 3` px. The
  path wanders as one line and is then cut, each dash drawn in the kind (a brush dash is a
  tapered dab). A stitch's own stitches replace the pattern; with segment 0 it takes the
  pattern as its stitches. The realistic kinds are their own pattern: they ignore
  `strokeStyle` and `strokeCompound`.
- **Drawn compound lines:** with `strokeCompound` each band the mask would keep is its own
  drawn line, offset from the centre line, over the same wandering path.
- **Determinism:** the noise comes from a fixed PRNG (mulberry32) seeded with a hash
  (FNV-1a) of the element id, never stored; numbers are rounded to 0.01 px. The same
  document renders byte for byte the same every time; a copy of an element (a new id)
  draws a little differently.
- **Cache:** the geometry is cached per element (key: id, path, kind, parameters, width,
  dash, compound, and for the realistic kinds the rotation and flips; the last 2000), so
  the canvas, the rail and the exports compute it once. A page of 200 drawn lines stays
  interactive; a realistic kind draws a 1000 px line at 6 px in a few milliseconds (the
  fastest of five runs in CPU time stays under 40 ms), and each kind has a point budget
  based on how much geometry its material draws.
- **PowerPoint:** a drawn line exports as a freeform (`a:custGeom`, one `a:path` per piece)
  filled with the stroke colour (alpha for crayon and opacity), no outline, editable in
  PowerPoint; its box is the line's box grown evenly to hold the drawing, so it turns about
  the same centre. A shape with a drawn outline exports as a group of the shape (its fill,
  no outline) and that freeform. A realistic kind exports one freeform per layer, filled
  with the layer's mixed colour (`a:alpha` for its alpha), grouped (`p:grpSp`); with a
  shape the group holds the shape and the layers. Never a picture: a drawing over 6000
  points (all layers together) first drops layers, in this order, until it fits:
  highlights, translucent shade (twist marks), holes, shadows; the body, tint and opaque
  shade are never dropped. What is left over 6000 points is simplified
  (Ramer–Douglas–Peucker, tolerance doubled from 0.25 px) until it fits. Import brings a
  freeform back as a plain freeform shape and a group of them as a group of freeform
  shapes (the kind is not recovered). Compound lines keep `cmpd`.
- **Picking a kind:** the shape outline popover (Border) and the line toolbar have a
  Line kind list: Plain and the 23 kinds. Picking one sets `strokeKind` and drops
  `strokeParams` (the kind's defaults apply); Plain removes both. With a realistic kind
  the dash style and the compound type are disabled.
- **Templates:** the validator accepts every kind and warns (never fails) when a
  template gives a realistic kind a dash style or a compound type, which it ignores.
- **Word pages** (`docx-page.ts`): a drawn shape or line is never a plain rectangle or
  rule; it goes into the page picture.
- **Acceptance:** `drawn geometry is the same for the same element id`,
  `drawn geometry differs between element ids`,
  `every drawn kind draws lines, rects, ellipses and open paths at 1 to 12 px`,
  `stitch segment sets the stitch length and 0 draws a continuous thread`,
  `taper narrows brush ends`, `dashed drawn lines are cut into dashes`,
  `drawn compound lines draw one stroke per band`, `drawn geometry is cached per element`,
  `200 drawn lines generate within budget`, `plain strokes render unchanged without
strokeKind`, `drawn lines and outlines export to SVG as filled pieces`,
  `compound lines draw as bands`, `a drawn line exports to PowerPoint as a freeform`,
  `a shape with a drawn outline exports as a group of the shape and its outline`,
  `the seven original kinds draw what they drew before layers`, `the seven original
kinds export what they exported before layers`, `every realistic kind draws lines,
curves, rects and ellipses in layers at 1.2 to 16 px`, `no two pieces of a translucent
layer overlap`, `the level of detail follows the width`, `light stays at the top left
of the page whatever the rotation and flips`, `closed outlines fit whole repeats`,
  `realistic kinds ignore dashes and compounds`, `tones are mixed from the stroke colour`,
  `a drawing over budget drops layers in order before simplifying`, `a realistic kind
generates a 1000 px line within budget`, `a realistic kind keeps a 1000 px curve within its
point budget`, `a realistic drawn line exports as a group of
one freeform per layer`, `a line kind picked in the outline popover draws in layers`.
