<!-- SPDX-License-Identifier: Apache-2.0 -->

# PPTX ↔ artboard mapping (Slides, phase 8b)

How the Slides editor (`packages/artboard`, `kind: 'deck'`) imports and exports
`.pptx` through the upstream engines, what the import report lists, and what the editor
cannot edit yet. `.glad` stays the lossless format;
PPTX is an interchange format.

Path shorthands: **E** = `packages/pptx-engine/src`, **R** = `packages/pptx-render/src`,
**A** = `packages/artboard/src`. Every `file:line` was checked against the code on
2026-10-09. A probe (open the three local decks, build a three-slide deck from
`createBlankPptx`, save, re-open, validate) confirmed the export path and the unit
conversions below. Its output passed `tools/ooxml-validate` with no problems.

Classes used in the tables:

- **(a)**: mappable now.
- **(b)**: mappable after a small artboard model change. The field is named, and all of
  them are collected in [Model extensions](#model-extensions-class-b).
- **(c)**: not representable. It goes in the import report. If it is a hard trigger, it
  is listed as not yet editable (see [Not yet editable](#not-yet-editable)).

## Decisions

1. **One fixed design scale: 6350 EMU per artboard px**, i.e. 1.5 × the 96 dpi pixel.
   - Import: `doc.width = round(cx / 6350)` and `doc.height = round(cy / 6350)`, so 16:9
     (12192000 × 6858000) becomes 1920 × 1080, which is what the presentation templates
     use (A/data/presets.ts:15).
   - A 4:3 deck (9144000 × 6858000) becomes 1440 × 1080, not the 1024 × 768 preset.
   - **1 pt = 2 px exactly** (12700 / 6350); the probe read a 44 pt title as 88 px.
   - Export multiplies by 6350. A document of another kind (design, website, app, video)
     is CSS px, 96 to the inch: it is scaled whole by 1.5 before the writer, so its px are
     9525 EMU (editors/design.md, PDF and print page size). A deck whose `cx` is not a multiple of 6350 (fixture 01:
     12191695 EMU → 1919.95 px) changes by less than 1 px on a round trip. We accept that.
   - PowerPoint opens slides of 1 to 56 in a side (144 to 8064 px). A document with a side
     outside that is scaled as a whole into it (`inSlideSize`), as the PDF export scales a page
     past 200 in, and the notice says so: a 90 px high banner's slide is 1 in high. A deck
     opened from PowerPoint keeps its size, whatever it is. A page over 56 times as long as wide fits at no scale and is refused with a
     sentence. Acceptance (`slide-size.test.ts`): `a document under 1 in or over 56 in is scaled
as a whole`, `an opened deck keeps its size, and what is on it, over 56 in`, `a page no slide can hold is
refused`.
2. **Geometry comes from the render tree, content comes from the engine model.**
   - Import calls `buildRenderSlide(slide, deck.size, { fitWidthPx: cx / 6350 })`
     (R/build-slide.ts:134, options at :74). That gives `viewport.scale = 1.5`, so every
     `RenderNode.box` is already in artboard px.
   - The render tree has already done the hard work:
     - placeholder transforms are inherited from the layout or master (the boxes of
       `doc.layouts` too, `layoutPlaceholders`: PowerPoint's own layouts leave out the
       frame of a title or body that is where the master has it; `a moved title stays a
title, and New Slide has its boxes, on a layout whose placeholders have the master's
frame`);
     - group `chOff`/`chExt` scaling is applied (children are group-local, R/render-tree.ts:372);
     - rotation and flips are on `PlacedBox` (R/coords.ts:95);
     - preset geometry is resolved to `cornerRadiusPx`, `polygonPoints` or `pathData`
       (R/render-tree.ts:296);
     - table cells carry their table-style fills and borders (R/render-tree.ts:392). The
       model's `TableCell.fill` is explicit-only (E/types.ts:638).
   - Each node's `sourceId` joins it to its engine element, and import reads text and
     style from that element.
   - Do not read `RenderTextLayout.fontScale` outside the browser: Node uses
     `HeuristicMetrics`. Use the stored `TextBody.fontScale` (E/types.ts:395).
3. **Placeholders flatten.** The parser resolves the slide → layout → master → theme
   chain into every run and paragraph:
   - `fontSize`, `fontFamily`, `color` and `bold` are filled in, with `*Implicit` flags
     and a `styleSrc` provenance (E/types.ts:156-274);
   - the placeholder transform is resolved too.
     The probe showed this on fixture 01, which is placeholder-only. Its title runs read
     44 pt Calibri from "master titleStyle". So **masters with placeholders are not a
     compatibility trigger** (the trigger list in `editors.md` and `HANDOVER.md` should be
     updated to match). Empty placeholders (no run text) are dropped.
4. **Master and layout decorations** (`Slide.decorations`, E/types.ts:714): non-placeholder
   master shapes, plus the footer, date and slide-number placeholders. They are imported
   on every page as normal elements at the bottom of the z-order, with `locked: true`.
   The report says "flattened" (info). A slide's own date, footer and slide-number
   placeholders import as Header and Footer boxes (`footer: 'date' | 'text' | 'number'`;
   `a slide’s date, footer and slide number boxes import as Header and Footer boxes`). On export they become ordinary slide shapes; the
   master linkage is lost.
   **Header and Footer boxes:** each is written as an ordinary text box whose name says which
   it is (`Header and Footer Date 4`, `… Text 5`, `… Slide Number 6`; `src/glad/footer-boxes.ts` of
   the engine), and a text box of the slide with such a name opens as that box, so the dialog finds
   it (`Header and Footer finds and changes its boxes in a reopened file`). They are not written
   as placeholders: a slide's placeholder replaces the one its master or layout draws, which then
   goes from the slide (`a PowerPoint master's own footer, date and number stay beside the Header
and Footer boxes`). For PowerPoint's own dialog they are ordinary boxes. A box
   with another name (the user's, a Morph name, a PowerPoint placeholder's) is written under that name and reopens
   as an ordinary box (`a Header and Footer box named %s by the user stays when the dialog changes the footer`). A box in a group has no such name (`a Header and Footer box in a group is none of the dialog’s, before a save and after`).
5. **Theme colours and fonts are baked** into literal values on import. Export writes
   explicit values only. The theme itself (colour scheme and Latin major/minor fonts)
   round-trips as `doc.theme`, and it follows Colors (editors/design-formatting.md › Themes), so
   the slides and PowerPoint's theme agree. The Slides op trims each colour before writing it
   (`setThemeColors saves pasted colours without surrounding spaces`).
6. **Shapes with text become two elements.** An artboard `ShapeElement` has no text
   (A/types.ts:203). A pptx `sp` with both geometry and text imports as a group of the
   shape and a text element. Export does not merge them back.
   - The text's box is the preset's text rectangle (`a:rect` in ECMA-376's
     presetShapeDefinitions.xml, with the shape's size, adjustments and flips), as in PowerPoint.
     `shapeTextBox` is the one source, at opening, in the editor and at saving. A freeform's and a
     pie's is the whole box; a centred or right-aligned text that does not wrap has the shape's
     width about the same middle or to the same edge (`the text of a chevron, a star or a circle
lies in the part PowerPoint keeps for it`).
   - A text that lies there follows its shape in the same step, whatever changes the shape's size,
     adjustments, flips or preset (from one with a text rectangle), or the text's alignment or
     wrapping: the handles, the panel, the
     assistant, the CLI (`follows the shape's handle, size and preset in the same undo step`,
     `follows the assistant's and the CLI's ops; a box an op gives it is kept`). One put elsewhere,
     or over the whole box as Slides puts typed text, stays (`a text put elsewhere, or over the whole
box, stays there`).
   - Saved onto the original, such a pair stays one shape; a text moved out of the rectangle, or a
     placeholder left with neither fill nor outline, is written as two, so that opened again nothing has
     moved (`a text is where it was once saved and opened again: %s`, `a resized, adjusted or
realigned shape stays one shape with its text`, `a group of such shapes, flipped or not, scales with
their texts`, `a save without an edit changes nothing, a move only the place`).
   - A preset with neither fill nor outline and a text rectangle opens as such a pair too, its shape
     unseen, with the box's shadow and glow on the text (2026-12-31; `the text of an unseen shape stays
in its part of it: one %s`, `an unseen shape's shadow falls on its text`). A placeholder, which is one
     text box, one whose paragraphs have effects of their own, which a pair cannot play (`the text of an
unseen shape with effects by paragraph is alone`), and a preset whose text has the whole box open as the text alone, whose size is the
     shape's then (`a text alone in a preset shape is resized with it`).

## Units

| Quantity              | pptx (engine model)                                                                                                  | artboard                                                       | Import                                                                    | Export                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Length                | EMU (E/types.ts:17)                                                                                                  | px                                                             | `emu / 6350`                                                              | `px * 6350`                                                      |
| Font size             | `TextRun.fontSize` pt (E/types.ts:197)                                                                               | `fontSize` px                                                  | `pt * 2`                                                                  | `px / 2`                                                         |
| Letter spacing        | `TextRun.letterSpacing` pt (E/types.ts:201; parse already divides `spc` by 100, write multiplies, E/generate.ts:712) | `letterSpacing` em                                             | `pt / fontSizePt`                                                         | `em * fontSizePt`                                                |
| Line spacing          | `Paragraph.lineHeight` % of a 1.2 em line (R/text-layout.ts:1011-1017); `lineExact` pt (E/types.ts:315-316)          | `lineHeight` × fontSize                                        | `1.2 * pct / 100` (absent: 1.2); exact: `pts / fontSizePt`                | `pct = lineHeight / 1.2 * 100`                                   |
| Autofit shrink        | `fontScale`, `lnSpcReduction` (E/types.ts:395-397)                                                                   | `fontScale`, `lnSpcReduction` (nominal sizes kept)             | copy; drawn by `fitted` (A/text/autofit.ts)                               | copy into `<a:normAutofit>`                                      |
| Rotation              | `Transform.rot` 1/60000°, clockwise (E/types.ts:36)                                                                  | `rotation`°, clockwise around the centre                       | `rot / 60000`                                                             | `deg * 60000`                                                    |
| Bold                  | `bold` boolean                                                                                                       | `fontWeight`                                                   | `bold ? 700 : 400`                                                        | `fontWeight >= 600`                                              |
| Colour                | `#RRGGBB(AA)` resolved (E/types.ts:45)                                                                               | CSS string                                                     | copy                                                                      | normalise to `#RRGGBB(AA)`. Run colours lose alpha (see Export)  |
| Linear gradient angle | 1/60000°, 0 = left → right (`GradientFillPatch.angle`, E/generate.ts:1053)                                           | CSS degrees, 0 = to top (A/types.ts:21)                        | `css = ooxml/60000 + 90`                                                  | `ooxml = ((css - 90 + 360) % 360) * 60000`                       |
| Shadow                | `ShadowEffect` dist, dirDeg, blurRad (EMU) (E/types.ts:132)                                                          | `Shadow` x, y, blur, inner, sx, sy, kx, ky, align (A/types.ts) | `x = dist*cos(dir)/6350`, `y = dist*sin(dir)/6350`, `blur = blurRad/6350` | `dist = hypot(x,y)*6350`, `dirDeg = atan2(y,x)`; the rest copied |
| Stroke width          | `Stroke.width` EMU (E/types.ts:100)                                                                                  | `strokeWidth` px                                               | `/ 6350`                                                                  | `* 6350`                                                         |
| Picture crop          | `srcRect` l, t, r, b fractions (E/types.ts:567)                                                                      | `cropX`, `cropY`, `cropScale` cover-fit (A/utils/crop.ts:6)    | see [Pictures](#pictures)                                                 | see [Pictures](#pictures)                                        |

Text box insets default to 91440 / 45720 EMU, which is 14.4 / 7.2 px
(`DEFAULT_BODY_INSETS`, E/parse.ts:105). Artboard text keeps them as `insets` (px).

## Import (pptx → artboard)

Entry point: `openPptx(bytes)` (E/index.ts) returns `{ deck: SlideDeck, archive }`.
`SlideDeck` is at E/types.ts:722 and `Slide` at E/types.ts:689. Then, for each slide,
`buildRenderSlide` (decision 2).

### Deck and slides

| pptx           | Engine source                                                                                                            | Artboard target                                                       | Class / notes                                                                                                                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slide size     | `deck.size` cx, cy (E/types.ts:726)                                                                                      | `doc.width`, `doc.height`                                             | (a) Decision 1.                                                                                                                                                                                                                                                                                                                        |
| Slide order    | `deck.slides` order = `sldIdLst` (`archive.readPresentation()`, E/zip.ts:135)                                            | `doc.pages` order                                                     | (a)                                                                                                                                                                                                                                                                                                                                    |
| Document kind  | n/a                                                                                                                      | `doc.kind = 'deck'`, `schema` current, `name` from the file name      | (a)                                                                                                                                                                                                                                                                                                                                    |
| Hidden slide   | `getSlideHidden(slide)` (E/index.ts)                                                                                     | `Page.hidden`                                                         | (a) Written back with `setSlideHidden`.                                                                                                                                                                                                                                                                                                |
| Sections       | `getSections(opened)` (E/sections.ts:86)                                                                                 | `doc.sections` (each starts at its first slide's page)                | (a) Written with `setSections`; saving onto the original rewrites them only when they changed.                                                                                                                                                                                                                                         |
| Speaker notes  | `readNotes(archive, slide.path)` and `writeNotes` (src/notes.ts)                                                         | `Page.notes`                                                          | (a)                                                                                                                                                                                                                                                                                                                                    |
| Comments       | the slide's comments part, read by `readComments` (src/comments.ts)                                                      | `Page.comments`, each one's place in `PptxSource`                     | (a) Written back by `writeComments` (src/comments.ts).                                                                                                                                                                                                                                                                                 |
| Transition     | `getSlideTransition(slide)` (E/index.ts); auto-advance `getSlideAdvanceTime` (E/index.ts)                                | `Page.transition { effect, duration }` (A/types.ts:52)                | (a) for `fade`, `push` and `zoom`. Other kinds map to `fade` (approx). `morph` is `'morph'` (written with PowerPoint's `p159` 2015/09 namespace and `p14:dur`). The engine reads no duration: import parses `spd` / `p14:dur` from `slide.bodySuffix` itself (fast 500, med 750, slow 1000 ms). Auto-advance: `Page.advanceAfter` (a). |
| Embedded fonts | `readEmbeddedFonts(archive)` (src/embedded-fonts.ts)                                                                     | `fonts` returned next to the document, registered as the deck's faces | (a) [pptx-embedded-fonts.md](pptx-embedded-fonts.md). Not added to the model or to a fresh export; saving onto the original keeps them.                                                                                                                                                                                                |
| Default shape  | theme `<a:objectDefaults><a:spDef><a:spPr>` (solid fill, `a:ln` colour and width), read and written by `src/defaults.ts` | `doc.defaultShape`                                                    | (a) written only when it changed: only spDef's own `a:spPr` is read (`<a:spPr/>` is no default) and replaced, so its `a:style` and the other object defaults stay.                                                                                                                                                                     |

### Background

| pptx                   | Engine source                                                              | Artboard target                                                                                                            | Class / notes                                                                                                                                                                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Solid                  | `slide.background {type:'solid'}`, inherited and resolved (E/types.ts:704) | `Page.background = '#RRGGBB(AA)'`                                                                                          | (a)                                                                                                                                                                                                                                                                                                            |
| Gradient               | `{type:'gradient', stops, angle, path}` (E/types.ts:50)                    | `GradientFill { type, angle, stops[{color, offset}] }`                                                                     | (a) `path:'circle'                                                                                                                                                                                                                                                                                             | 'rect' | 'shape'`becomes`'radial'`. `scaled`, `fillTo`and`tileRect` are dropped (approx). |
| Picture                | `{type:'image', mediaRef, mode, alpha, fillRect, duotone…}`                | `Page.backgroundImage` (`src`, `mode`, `tile` size from the bitmap's size, dpi and `sx`/`sy`, `transparency` from `alpha`) | (a) `fill` (cover) is written as `a:stretch` with a centred `a:srcRect` from the picture's pixel size against the slide, and that crop reads back as `fill`. Tile offsets and alignment other than top left are approx. Recolour effects (`duotone`, `clrChange`, `lum`, `biLevel`) and `fillRect` are approx. |
| Pattern                | `{type:'pattern', fg, bg, preset}`                                         | `bg` colour                                                                                                                | (c) approx.                                                                                                                                                                                                                                                                                                    |
| Hidden master graphics | `slide.masterSpHidden` (E/types.ts:708)                                    | no decorations; shown ones are elements marked `master` (Hide background graphics)                                         | (a)                                                                                                                                                                                                                                                                                                            |

### Text boxes and placeholders

The source is a `TextElement` (E/types.ts:534) with `type 'text'`, or `type 'shape'` with
`noGeometry`. The render node is a `ShapeRenderNode` with `text: RenderTextLayout`
(R/render-tree.ts:258, :296). The target is an artboard `TextElement` (A/types.ts:107).

| pptx                                          | Engine field                                                        | Artboard field                                    | Class / notes                                                                                                                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Box                                           | `node.box` and `node.text.insets`                                   | `x`, `y`, `width`, `height`, `rotation`; `insets` | (a) The box is PowerPoint's; its insets pad the text.                                                                                                                                 |
| Vertical anchor                               | `TextBody.anchor` (E/types.ts:387)                                  | `verticalAlign`                                   | (b). Without it, import measures the text (A/export/measureText.ts) and moves `y`, which is approx. Titles are `anchor=middle`, so this is the most visible text gap.                 |
| Autofit                                       | `TextBody.autofit` (E/types.ts:393)                                 | `autoHeight`                                      | (a) `resize` gives `autoHeight: true`. `none` gives `false`. `shrink` gives `false` and `autofit: 'shrink'` with the cached `fontScale` and `lnSpcReduction`; run sizes stay nominal. |
| Wrap                                          | `TextBody.wrap`                                                     | `wrap: false`                                     | (a)                                                                                                                                                                                   |
| Vertical text, columns, WordArt warp, 3D text | `vert`, `numCol`, `txWarp`, `extrusion3d` (E/types.ts:400-408)      | `vertical`, `columns`, `warp`; 3D text none       | (a) for direction, columns and warp (envelope warps and the button draw glyph by glyph, approx); 3D text approx.                                                                      |
| Placeholder                                   | `ElementBase.placeholder` (E/types.ts:469)                          | ordinary text element                             | (a) Decision 3. Empty placeholders are dropped.                                                                                                                                       |
| Hidden shape                                  | passthrough with `noChip` (`isHiddenElement`, E/parse.ts:303, :377) | dropped                                           | (c) info. Only its `xfrm` is parsed.                                                                                                                                                  |
| Name                                          | `ElementBase.name`                                                  | `name`                                            | (a)                                                                                                                                                                                   |

**Runs** (`Paragraph.runs[]: TextRun`, E/types.ts:164 → `TextParagraph.runs[]: TextRun`,
A/types.ts:98, rules in A/text/runs.ts). Build every run fully resolved, then set the
element base style to the most common run style and call `normalizeText` (A/text/runs.ts:87).
That drops overrides equal to the base and merges runs.

| pptx run                     | Engine field                                                                       | Artboard run field                     | Class / notes                                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text, line breaks            | `text`. `<a:br/>` arrives as `\n` inside a paragraph                               | `text`                                 | (a) A `\n` inside a pptx paragraph starts a new artboard paragraph (approx: the pptx paragraph boundary is lost).                                        |
| Bold, italic                 | `bold`, `italic` (`*Implicit` ignored on import)                                   | `fontWeight`, `italic`                 | (a)                                                                                                                                                      |
| Underline, strike            | `underline` + `underlineStyle`; `strike` + `strikeStyle`                           | `underline`, `strike`                  | (a). Double, wavy and similar styles become single (approx).                                                                                             |
| Size                         | `fontSize` pt                                                                      | `fontSize` px (`pt * 2`)               | (a)                                                                                                                                                      |
| Colour                       | `color` (resolved, may carry alpha)                                                | `color`                                | (a). `gradient` text fill gives the mid-stop colour (approx).                                                                                            |
| Latin and East Asian font    | `fontFamily` (resolved), `latinFamily`, `latinFont`, `eaFont` (E/types.ts:206-227) | `fontFamily` (one family)              | (a) for one family. Use `fontFamily`, which the engine already picked by script. A second family (Latin vs ea) is lost (approx, reported once per deck). |
| Letter spacing               | `letterSpacing` pt                                                                 | `letterSpacing` em (`pt / fontSizePt`) | (a)                                                                                                                                                      |
| Super- and subscript         | `baseline` % (E/types.ts:248)                                                      | `baseline`                             | (b). Without it: (c) approx, plain text.                                                                                                                 |
| Caps                         | `cap` `'all'`, `'small'`                                                           | `textTransform: 'uppercase'`           | (a), on the box or on its runs like any run style (`all caps on part of the text round-trips as cap="all" on those runs`). Small caps are approx.        |
| Highlight                    | `highlight`                                                                        | run `highlight`                        | (a)                                                                                                                                                      |
| Outline                      | `outline { color, widthEmu }`                                                      | element `strokeColor`, `strokeWidth`   | (a) when uniform.                                                                                                                                        |
| Run shadow, glow, reflection | `shadow`, `glow`, `reflection`                                                     | element `shadow`, `glow`               | (a) shadow and glow when uniform (the glow on every run's `rPr`); reflection approx.                                                                     |
| Hyperlink                    | `hyperlink` url or `slide:N` (E/types.ts:250); `getRunLinks` (E/hyperlink.ts:197)  | element `link`                         | (a) when one link covers all the text. Otherwise (b) a run `link`, or (c) info.                                                                          |
| Field                        | `field` (slidenum, datetime)                                                       | baked `text`                           | (c) info (no longer updates).                                                                                                                            |
| Math                         | `rawXml` (E/types.ts:171)                                                          | a picture, or a line of the `text`     | (c) approx, below.                                                                                                                                       |

A link on some of the words is a link of those words, never of their box (`a link on a word is not a
link of its element`). One that all the words share is changed and removed on the words (`the link of
all the words of a text box is changed and removed on them`).

PowerPoint keeps a picture of a box with an equation beside the box itself, in its
`mc:Fallback`. A box with nothing but an equation is a shape filled with that picture; one
with words too, or without the picture, is text with the equation on one line (`a box with
nothing but an equation shows PowerPoint’s picture of it`).

PowerPoint's time fields use their format for the displayed value and exported
cached text. In particular, `datetime10` and `datetime11` use a 24-hour clock, while
`datetime12` and `datetime13` include the day period; `datetime11` and `datetime13`
include seconds. `datetime8` and `datetime9` include both the date and 12-hour time,
with seconds in `datetime9`. `datetime2` to `datetime7` are the long and short
month forms. The Region supplies names, order and punctuation (`writtenDate`);
a worker cannot read it, so each save hands it over (`the save worker writes a date in the page's
Region`; `every worker that reaches the Region is handed it`, `tools/tests/worker-region.test.mjs`). The field type
remains in the saved file, and a field in a box saved in place keeps its cached text, which PowerPoint
renews when it opens the file. Acceptance: `a moved time field shows and saves its time format`,
`a date field shows its own format in the Region's language`.
The format meanings follow the [DrawingML field documentation](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.drawing.field).

**Paragraphs** (`Paragraph`, E/types.ts:299). Schema 3 gives `TextParagraph` its own `align`, `spaceBefore`, `spaceAfter` and `level`, so these import and export per paragraph; the box takes the most common alignment. A soft break keeps the spacing on the outer ends of its pptx paragraph. Line spacing stays per box. First slice: element-level values come from
paragraph 0, and the report lists boxes whose paragraphs differ. Later, the (b) fields on
`TextParagraph` make it exact.

| pptx paragraph         | Engine field                                                        | Artboard                                                                                     | Class / notes                                                                                                 |
| ---------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Alignment              | `align` (E/types.ts:301)                                            | `align`; per paragraph `TextParagraph.align`                                                 | (a) when uniform, else (b).                                                                                   |
| Bullets                | `bullet {type:'char', char, font, color, sizePct}` (E/types.ts:322) | `listStyle: 'bullet'` (artboard always draws "•")                                            | (a) for any char bullet. A custom glyph, font, colour or size is approx. `type:'blip'` is approx.             |
| Numbering              | `bullet {type:'number', numType, startAt}`                          | `listStyle: 'number'` (artboard draws "1.")                                                  | (a) for `arabicPeriod`. Other `numType` values (`arabicParenR`, roman, alpha…) and `startAt != 1` are approx. |
| Level, indent          | `level`, `marL`, `indent` (E/types.ts:313, :345, :349)              | the list indent is fixed at 1.4 em (A/text/list.ts, as `LIST_INDENT`); `TextParagraph.level` | (b). Without it: approx.                                                                                      |
| Line spacing           | `lineHeight`, `lineExact`                                           | `lineHeight` (see [Units](#units))                                                           | (a) when uniform, else (b) `TextParagraph.lineHeight`.                                                        |
| Space before and after | `spaceBefore`/`After` (pt), `*Pct` (E/types.ts:318-321)             | `TextParagraph.spaceBefore`/`spaceAfter` (px)                                                | (b). Without it: approx.                                                                                      |
| Tabs                   | `tabStops`, `defTabSz`                                              | none                                                                                         | (c) approx.                                                                                                   |
| RTL                    | `rtl` (E/types.ts:305)                                              | `TextParagraph.rtl`                                                                          | (a) both ways; `rtl="0"` (explicit left to right) imports as absent.                                          |

### Shapes

The source is a `TextElement` with `type 'shape'` (E/types.ts:534). The render node is a
`ShapeRenderNode` (R/render-tree.ts:296). The target is a `ShapeElement` (A/types.ts:203).
Its `shapeId` keys into `SHAPES` (A/data/shapes.ts:105); each entry is one path in a
0 0 100 100 viewBox, stretched to the box.

| pptx                                                              | Engine field                                                                    | Artboard                                                                                                                                                                                                                                                                | Class / notes                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any preset shape (all 176 of ECMA-376's but lines and connectors) | `presetGeometry`, `adjust`                                                      | the library shape that draws it: `rect`→`rect`, `ellipse`→`circle`, `rtTriangle`→`right-triangle`, `diamond`→`diamond`, the presets with hand-written handles (below), every other preset `prst:<preset>`; `roundRect` with adj ≥ 50000 → `pill`; `adjust` from `avLst` | (a) Exact at any size, both ways: export writes `<a:prstGeom prst>` with its `avLst`. `prst:` shapes draw from ECMA-376's presetShapeDefinitions (A/data/ooxml-geometry.ts), outline-only and shaded paths included.                                                                                                                                                                                                                                                 |
| Custom geometry                                                   | `customGeometry {path, fillPath, strokePath}`, normalised 0..1 (E/types.ts:498) | `ShapeElement.path` (`path` scaled by 100); `fillPath` and `strokePath`                                                                                                                                                                                                 | (b) `path`. Without it: `rect` and a hard trigger. Stroke-only subpaths are approx.                                                                                                                                                                                                                                                                                                                                                                                  |
| No geometry, text only                                            | `noGeometry`                                                                    | text element only                                                                                                                                                                                                                                                       | (a)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Fill                                                              | `fill` solid, gradient or image (`blipFill`)                                    | `fill`; an image fill `fillImage`                                                                                                                                                                                                                                       | (a). An image fill is `fillImage` (stretch or tile; tile offsets and alignment approx; recolouring approx). A pattern fill is `fillPattern` (preset, `fg`, `bg`) both ways; `<a:grpFill/>` takes the group's fill.                                                                                                                                                                                                                                                   |
| Line                                                              | `stroke {fill, width, dash, cap, join, compound}` (E/types.ts:97)               | `stroke`, `strokeWidth`, `strokeStyle`, `strokeGradient`, `strokeCap`, `strokeJoin`, `strokeCompound`                                                                                                                                                                   | (a) both ways. `strokeDash` keeps the imported preset and dash lengths in stroke-width multiples; `strokeStyle` keeps the nearest editor preset. A gradient line is `strokeGradient` (`stroke` keeps its first stop). Caps `flat`/`rnd`/`sq`, joins and `cmpd` copy. A drawn line (`strokeKind`) exports as a filled freeform, grouped with its shape for a drawn outline, and imports as a plain freeform (editors/design-formatting.md, Drawn and compound lines). |
| Flip                                                              | `transform.flipH`/`flipV`                                                       | `flipH`/`flipV`                                                                                                                                                                                                                                                         | (a)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Shadow                                                            | `shadow` (outer, inner, perspective `sx`/`sy`/`kx`/`ky`/`algn`)                 | `shadow` with `inner`, `sx`, `sy`, `kx`, `ky`, `align`                                                                                                                                                                                                                  | (a) both ways (`<a:outerShdw>`, `<a:innerShdw>` in `effectLst`).                                                                                                                                                                                                                                                                                                                                                                                                     |
| Glow, reflection, soft edge, fill overlay                         | `glow`, `reflection`, `softEdge`, `fillOverlay` (E/types.ts:547-556)            | none                                                                                                                                                                                                                                                                    | (c) approx.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 3D                                                                | `scene3d` (E/types.ts:511)                                                      | `bevel` (a top bevel, `bevelT`)                                                                                                                                                                                                                                         | (c) approx: drawn flat, the report says `shape.3d`; a straight-on top bevel is `bevel`, drawn as a lighting gradient (`shape.bevel`) and written back as `sp3d/bevelT`. (A hard trigger until the corpus sweep below.)                                                                                                                                                                                                                                               |
| Text in the shape                                                 | `text`                                                                          | a sibling text element; the two are grouped (decision 6)                                                                                                                                                                                                                | (a)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

Presets with yellow handles in the artboard (`roundRect`, `triangle`, `parallelogram`,
`trapezoid`, `chevron`, `rightArrow`, `leftArrow`, `donut` written by hand, and every
`prst:` shape with an `avLst`, its `ahXY`/`ahPolar` handles read from its definition;
A/data/adjust.ts) import as that library shape with `adjust` (the preset's `avLst`,
defaults filled in) and draw from ECMA-376's formulas; export writes the preset with its
`avLst`. A plain `rounded-rect` writes `roundRect` with `adj = 12000`, the corners it draws. Office fonts without a
self-hosted face draw in metric-compatible faces under their own name (Calibri: Carlito,
Cambria: Caladea, Arial, Times New Roman and Courier New: Liberation; A/fonts/office.ts);
other unavailable families are listed in the import summary's `fonts`. HTML and SVG
exports name such fonts but do not bundle the substitute faces.

### Lines and connectors

Connectors parse into a `TextElement` with a line preset (E/parse.ts:692-720). The render
node has `line { points, bezier, headEnd, tailEnd }` (R/render-tree.ts:296), and
`isConnectorPreset` is at R/preset-geometry.ts:15.

| pptx                         | Artboard                                                                                                                                             | Class / notes                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `line`, `straightConnector1` | `LineElement` (A/types.ts:219): the segment runs horizontally through the box centre and is rotated; a glued one is a `connector` of kind `straight` | (a). The endpoints are the box corners `(x,y)` and `(x+w,y+h)`, swapped by `flipH`/`flipV` and rotated by `rot`. Keep the centre; `width = hypot(w,h)`; `rotation = atan2(dy,dx)`; `height = max(24, 4 × strokeWidth)`, the artboard's line box, which leaves room for the arrowheads.                                                                                                                   |
| Arrowheads                   | `stroke.headEnd`/`tailEnd` (E/types.ts:88) → `startCap`/`endCap`                                                                                     | (a) `triangle`, `arrow`, `stealth` and `diamond` keep their type; `oval`→`circle`. Imported end dimensions are kept in `startCapSize`/`endCapSize` as stroke-width multiples.                                                                                                                                                                                                                            |
| Bent and curved connectors   | `LineElement.connector { kind: "elbow" \| "curved", vertical?, flipH?, flipV? }` (A/utils/connectors.ts): drawn between the box corners              | (a) for `bentConnector3`/`curvedConnector3`; a connector turned 90° or 270° is `vertical`. `bentConnector2/4/5` and `curvedConnector2/4/5` draw as the three-segment form, approx. `bend` is an elbow's `adj1` (absent: half way), both ways. Export writes `p:cxnSp` with `bentConnector3`/`curvedConnector3`, the flips and, for `vertical`, the page box turned back about its centre with `rot` 90°. |
| Connection sites             | `connector.start`/`end { id, site }`: glued ends follow the element (`routeConnectors` after an edit of the connector or an element it joins)        | (a) on import when our site (the middle of the top, left, bottom or right side, PowerPoint's order for a rectangle) is where PowerPoint drew the end; otherwise info, and the end is not glued. Export writes `a:stCxn`/`a:endCxn` to elements written on the same slide.                                                                                                                                |

The Office fixture `03-shapes-fills-lines.pptx` keeps its EMU line widths and
compound outlines. Import retains each preset's dash lengths and arrow-end type and
size; SVG drawing and PPTX saving use those values. Axis-aligned connectors use a
nonzero SVG viewport without moving their endpoints. A freeform keeps
all its paths; one that PowerPoint only draws (`fill="none"`) stands in the shape's one path there
and back (`thereAndBack`), so a fill, the file's or one given here, leaves it empty. What a shape's own `a:ln` does not say (its colour, width, dash, corners)
it takes from the line its style refers to, as in PowerPoint. Acceptance:

- `an outline with only a width, a dash or a colour takes the rest from the style`
- `PowerPoint line fixture keeps widths, dash presets and sized arrowheads`
- `PowerPoint freeform keeps both wave paths`
- `a freeform keeps the path it never fills when it is given a fill`
- `axis-aligned connectors have a nonzero SVG viewport`
- `PowerPoint line details reach the exported SVG and canvas`

### Pictures

The source is a `PictureElement` (E/types.ts:560). The render node is a `PictureRenderNode`
(R/render-tree.ts:337). The target is an `ImageElement` (A/types.ts:160).

- **Bytes:** `archive.entries.get(pic.mediaRef)` becomes a `data:` URL, so the `.glad` is
  self-contained.
- **SVG pictures:** a blip with the Office 2016 `asvg:svgBlip` extension opens as its SVG,
  not the raster fallback: the engine's `blipMediaRef` (E/parse.ts) points `mediaRef` at the
  SVG part, so `src` is an `image/svg+xml` data URL. Acceptance: `export then import gives
back the SVG, not the PNG`.
- Replacing a section zoom picture changes the zoom and the fallback that Slides opens
  (`replacing a section zoom picture updates its fallback on reopen`).
- **Alternative text:** `p:cNvPr descr` ↔ `alt`, both ways, so a picture written again (replaced,
  or on a slide written afresh) keeps it. An equation's is its LaTeX (`equation`), and the
  engine's own marks (`aislides-…`) are not text. A chart written again in Slides or Design keeps
  the text it had in the file, and a new one has none, not the engine's mark (`a chart written
again keeps its alternative text, and a new one has none`, `tests/chart-books.test.ts`). A picture
  marked as decorative has an empty `alt`, and an empty one is written with that mark. A line break is written as `&#10;`, as an
  attribute keeps no other (`line breaks in alt text open as such and are written as
references, and a decorative picture stays one`, `a picture's description is its alt text,
kept when it is replaced or its slide is duplicated`). Charts and groups have it the same way
  (`tests/alt-text.test.ts`; docs/spec/document-accessibility.md, Part D).
- **Natural size:** `naturalAspect` comes from `imageSizeFromBytes` (R/image-dpi.ts:105).
- **EMF and WMF:** browsers cannot draw them. Rasterise them with `metafileToDataUrl`
  (`@gladoffice/docx-engine/metafile`, packages/docx-engine/src/metafile.ts:92). Pass it in as
  an injected callback so Node tests do not load docx-engine. Without the callback: an
  empty frame (`src: ''`), approx. TIFF works the same way, through `tiffToDataUrl`
  (`@gladoffice/docx-engine/tiff`; acceptance `a TIFF picture in a pptx shows in Slides`).
  The file keeps the original TIFF. Pictures on the slide master
  and its layouts (Slide Master view) are rasterised the same way; a miss there is
  reported only on the slides that show the picture. A metafile or TIFF as a shape's picture
  fill (`p:sp` with `a:blipFill`, how LibreOffice writes every graphic of a converted Visio or
  Publisher drawing) is rasterised the same way into the shape's `fillImage`; without the
  callback the fill is lost and reported (`fill.picture`). Acceptance (`fills.test.ts`):
  `a metafile picture fill is rasterized`.
- **Crop:** the artboard model is cover-fit (A/utils/crop.ts:6-20). With
  `srcRect = {l, t, r, b}`, `visW = 1 - l - r`, `visH = 1 - t - b` and
  `a = naturalAspect * visW / visH`, the crop is exact only when `a` is within 1 % of
  `width / height`. In that case:
  - `cropScale = naturalAspect > width/height ? 1 / visH : 1 / visW`;
  - `cropX = l + r > 0 ? l / (l + r) : 0.5`;
  - `cropY = t + b > 0 ? t / (t + b) : 0.5`.
    When the aspects differ, PowerPoint stretches the picture: that is `ImageElement.stretch` (schema 3), which keeps the `srcRect` fractions as they are, negative ones (a letterbox) included.
- **Geometry** (docs/spec/editors/design-styles.md, Pictures cut to a shape): `presetGeometry`
  `ellipse` gives `radius: 'circle'`. `roundRect` gives `radius = adj / 100000 * min(w, h)`,
  or `mask: 'pill'` at adj ≥ 50000. Another preset gives `mask` with the library shape
  that draws it (`shapeForPreset`; its adjustments, and a flip of a preset that is not
  symmetric, are approx). A `customGeometry` that outlines one of the Crop to shape
  menu's masks at the picture's size (mirrored back when flipped) gives that `mask`;
  another is approx (a rectangle).
- **Effects:**
  - `opacity` (E/types.ts:571) → `opacity` (a);
  - `stroke` → `borderColor`/`borderWidth` (a);
  - `shadow` → `shadow` (a);
  - `lum` (brightness and contrast) is not drawn yet; it is reported as `picture.recolor` and
    stays in the file of an unchanged picture;
  - `duotone`, `clrChange`, `biLevel`, `softEdge`, glow and reflection → approx;
  - flips (a).
- **Video and audio:** `media` (E/types.ts:578). An embedded clip of a type the browser
  plays (`MEDIA_TYPES`: mp4, m4v, webm, mov, mp3, m4a, wav, ogg) becomes a `media`
  element: the part's bytes as a data URL, the picture as its poster (src/media.ts).
  Export writes it back with `addMedia` (media part, poster, `a:videoFile`/`a:audioFile`
  and `p14:media`). A poster that fails to load, or is not a bitmap `addPicture` takes,
  is left out like any other picture: the clip is still written. Loop, start automatically and volume live in the slide's timing in
  PowerPoint and are not written yet. A page's background music is written as this
  clip only: its `music` record (the edited score and the trim settings) stays in
  `.glad`, a stated limit (owner decision, 2026-11-12: PPTX is an exchange format;
  editors/design-objects.md, Background music). A linked clip, or one the browser cannot play,
  shows its poster and is a hard trigger.

#### Empty picture frames

A picture frame without a picture (`ImageElement.src` empty: templates' "put your photo
here" slots, role `picture`, `logo` or `qr`) has nothing PowerPoint can show as a picture.
Export writes it as a shape that keeps the layout, and import turns that shape back into
the frame (src/frame.ts). PowerPoint's picture placeholders (`<p:ph type="pic">`) are not
used: they need a matching placeholder on the slide's layout and break when the slide
changes layout.

- **Export:** a `p:sp` with the frame's box, rotation and flips. Its geometry is the one a
  picture with that frame's outline gets (`pictureGeometryXml`, Geometry above): a
  rectangle, `roundRect` for a radius, `ellipse` for the circle, the mask's preset or
  freeform (mirrored when flipped). It is filled `#E8EAF0` (the light grey of the editor's
  empty frame; a document colour, the same in both themes) at the frame's opacity, and
  outlined with the frame's own border, else 1 px (9525 EMU) of `#AAB2C5`. Shadow, glow,
  reflection and soft edges are written as for a picture. Its text body is empty.
- **Marker:** the shape's alternative text, `p:cNvPr descr`, is `gladoffice:frame`,
  followed by a space and a JSON object when the frame has fields that differ from a new
  frame's (`createImage`): `role`, `name`, `opacity`, `locked`, `radius`, `mask`,
  `borderColor`, `borderWidth`, `filters`, `recolor`, `cropX`, `cropY`, `cropScale`,
  `naturalAspect`, `picture`, `pictureOrigin`, `custom`. A typical template slot
  is `gladoffice:frame {"role":"picture"}`. Its name is `Picture Frame N`. The alternative
  text is the field PowerPoint, and LibreOffice when it saves the deck again (checked
  with Impress 2026-10-21: every frame came back), keep, and the engine already carries
  `descr` as editor-owned data (ink); a name is renamed more often.
- **Import:** a `p:sp` whose `descr` starts with `gladoffice:frame` (on a slide, in a group,
  on a layout or master) becomes an empty frame again: the box, rotation and flips from
  the shape, its shadow and effects as a picture's, everything else from the JSON. Its
  fill, outline and geometry are only for PowerPoint and are not read. The JSON is checked
  key by key (strings, finite numbers, a `#RRGGBB` border colour, known filters and
  recolour kinds); a value that does not fit is left out, and `src`, links, ids and any
  other key are never taken from it, so a file cannot make the frame load a picture.
  Moving, resizing, turning or flipping the frame in PowerPoint is kept.
- **Pictures that cannot be written** (a source that does not load, a cross-origin URL, a
  type `addPicture` does not take) are written the same way, so the layout survives, and
  are still listed in the export notice.
- **In a group:** each frame is a shape in the group, or on the slide when the group is
  flattened (Groups below). **Slide masters and layouts:** Export writes a frame
  on a master or layout page the same way (Slide master and layouts on export); a save
  writes a frame there again only when it changed (Saving a Slide Master edit).
- **Saving onto the original:** a frame that came from such a shape is written again
  when changed (its original is a frame, not a picture that could not be drawn); a new
  frame, also a new child in a kept group, is written as above.

Acceptance (`tests/frame.test.ts`): `an empty rectangular frame is written as a grey shape
with the frame's box and the marker`, `a rounded frame keeps its corner radius`, `a
circle-masked frame is an ellipse`, `a masked frame uses the picture's mask geometry`,
`frames in a group are written in their places`, `a picture that cannot be loaded leaves
its frame`, `empty frames validate against the schema`, `export then import gives back
the empty frames with the same box and shape`, `a marker frame inside a PowerPoint group
comes back as a frame`, `a frame's payload cannot set its source`, `a changed frame saved
onto its pptx is written again`; `tests/save-group.test.ts`: `a new empty frame in a kept
group is written`; E2E (`e2e/web/design.spec.ts`): `an empty picture frame exports to
PowerPoint as a marked frame`.

### Groups

Source: `GroupElement` (E/types.ts:602) and `GroupRenderNode` (R/render-tree.ts:372).
Target: `GroupElement` (A/types.ts:229).

- Children are group-local px with the scaling already applied, which is exactly the
  artboard convention. (a)
- Each child reads its own XML as it would on the slide. Saving, reopening and
  ungrouping keep names, picture effects, decorative marks, picture fill crops, visibility,
  connector ends and links. A hidden child never shifts another child's link in
  `slides read` (`group children keep the same properties as on the slide through an edit and ungroup`;
  every property of every kind of child, `tests/group-leaves.test.ts`: `is read as on the slide,
whatever it has, and keeps it through a later edit`, `is saved as on the slide, whatever it is
given`).
- A table that leaves a scaled group takes the scale into its columns and rows, not only its
  frame (`packages/pptx-engine/tests/ungroup-table.test.ts`; `a table of a scaled group keeps its
drawn columns and rows through Ungroup and a save`).
- Group rotation → `rotation`. (a)
- Group flips mirror child positions and geometry recursively, including the subgroups
  that hold a shape and its text; text stays readable
  (`group flips mirror nested shape geometry and child positions`).

**Writing a group** (2026-12-26), in an export and in a save onto the original. A group is a
`p:grpSp` when PowerPoint can hold a group with all that is on it and in it (`isRealGroup`,
`src/groups.ts`): its opacity is 1 and it has no link, and each child is a shape, text, line,
picture, chart or such a group, without effects of its own, a Morph name (`!!`), a placeholder's or
footer's role, or a glued end outside its group. Its children are written as shapes of the slide,
where they are before the group turns, linked and glued there, and grouped then, inner groups
first; the group has its box as its frame, with `chOff`/`chExt` equal to `off`/`ext`, its own turn, name,
hidden flag and effects. The next save finds it as it finds any PowerPoint group (Saving onto the
original).

Any other group is flattened as a whole, with the groups in it: its children are shapes on the
slide, with its turn and opacity folded in, and its link, hidden flag and effects on each.

A group made here is afterwards saved as any PowerPoint group is (Saving onto the original), so
what PowerPoint added to it since, such as alternative text and names, stays; one that then gets
what PowerPoint cannot group (a link, an opacity, an effect on a child) stays a group too. A nested
group's link is written on its own `p:cNvPr`, a picture fill cut anew keeps its effects, and a table put in a
resized group has its columns and rows in the group's child space.

Acceptance (`tests/new-group.test.ts`): `turned and nested groups come back as they were, every
leaf where it was`, `one that … after a save, is then ungrouped or has it undone, is saved as a new
file has it` (each edit), `a group in a resized group, or resized in one, keeps its turned shapes as drawn`,
`one that … keeps what PowerPoint added to it since`, `a table put in a group that was resized keeps its size`,
`an effect on a linked group in a group plays on all its shapes, again after the next save`, `a connector and the
group it is glued to stay glued when they are grouped`,
`a connector glued to a group stays glued when the group is resized`, `an untouched second save
changes no byte`, `an animation on a new group plays on the group`, `a connector stays
glued to the shapes in its group, and loose to one outside it`, `a group with what PowerPoint groups
cannot hold is written as loose shapes`.

### Tables

Source: `TableElement` (E/types.ts:651) and `TableRenderNode` (R/render-tree.ts:411).

- A table imports as a **table** (`TableElement`, docs/spec/editors/design-objects.md, Tables):
  - column widths and row heights are the steps of `gridX` and `gridY`;
  - each rendered cell (`TableCellRender`, R/render-tree.ts:392) gives its text (the
    cell paragraphs, as a text box would, re-expressed against the table style), its
    resolved fill (table style applied; explicit cell gradients retain their stops and
    direction), its four borders with preset dashes, its top-left to bottom-right
    diagonal border, its `gridSpan`/`rowSpan` (cut at
    the grid's edge) and its vertical anchor; cells a merge covers are `merged`;
  - an unchanged cell exports its original `a:txBody`, matched to the parsed cell by
    position; a merged cell may be self-closing (`<a:tc hMerge="1"/>`), and a row whose
    cell count does not match keeps no original text;
  - the most common text look becomes the table's text style, the most common line its
    border, and the median inset its padding; cells keep what differs.
- Export writes a `p:graphicFrame` with an `a:tbl` built in `src/table.ts` (the engine's
  table edits set borders only all-or-none): "No Style, No Grid", each cell's `a:tcPr`
  with its insets, anchor, four `a:ln*` and fill, `gridSpan`/`rowSpan`/`hMerge`/`vMerge`,
  and paragraphs from the same writer as text boxes. A table style's header and band fills
  are written as the cells' fills; `rtl` as `a:tblPr rtl="1"` (and read back).
- Office fixture acceptance: `PowerPoint table keeps dashed borders, diagonal and gradient through save`
  and `PowerPoint table details draw on the canvas and in SVG`. At 144 dpi the 1 pt
  borders use 8 px dashes and 6 px gaps; the 1.5 pt diagonal spans the cell; the
  gradient runs from #FFF3C4 at the left to #E07A1F at the right.
- A complex table (see the rules) is a hard trigger.

### Charts, SmartArt, OLE, media, unknown objects

Office chart fidelity (fixtures/slides/05-charts.pptx): charts whose scatter data,
series markers, rings, labels or axis settings exceed the editable model use the
existing SVG picture path. Acceptance in `packages/pptx-artboard/tests/chart.test.ts`:
`Office scatter keeps each series x values, markers and linear trendline`,
`Office doughnut keeps two rings and a 45 percent hole`,
`Office pie labels keep categories, percent format and the authored separator`,
`Office combo keeps the secondary percent axis`, and
`Office line markers and fixed column maximum survive import`.
The legend follows PowerPoint (2026-11-06): a linear trendline is listed after the series,
under its own `c:name` or as "Linear (series name)", with a sample of its line; a series
drawn as markers only shows its marker colour; a top or bottom legend too wide for one row
wraps onto more. Horizontal bars (and stacked groups) list bottom-up only beside a side
legend (left, right, top right); above or below the plot they go in series order.
Acceptance: `Office scatter lists its trendline in the legend, after the series` and
`Office horizontal bars list the legend in series order above or below, bottom-up beside`.
A doughnut series without a positive value has no ring, and each ring's labels sit in that
ring. A chart whose data breaks the drawing shows as the chart placeholder; the file still
opens (2026-12-22). Acceptance in `packages/pptx-render/tests`: `a doughnut with an empty ring
draws its other rings, each with its own labels` and `a chart that cannot be drawn becomes a
placeholder, the slide stays`.
Pie and doughnut labels follow `c:dLblPos` (2026-11-07): `outEnd` puts each label just
outside its slice on the slice's mid-angle, in the chart's text colour, with the edge of the
label nearest the pie a small gap from the rim; `bestFit` keeps a label inside when it fits
its slice and moves it outside otherwise; other positions and no position stay inside, in
white. An outside label wider than a fifth of the chart breaks at its spaces onto more
lines, as PowerPoint does ("Pharma, 17%" on two lines). Legend entries show what the series
draws (2026-11-07): a series drawn as a line shows a short sample of its line (colour, width,
dash), with its marker in the middle when it has markers; a marker-only series shows its
marker shape (circle, square, diamond, triangle, …) in its marker colour; bars, areas and
slices keep the square swatch. Charts with an outside label position are drawn by the
picture path, which keeps them. Acceptance: `Office pie labels sit outside the slices`,
`Office best-fit pie labels go outside only when they do not fit` and
`Office legends show line samples and marker shapes`.

| pptx                                    | Engine source                                                                                             | Class                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chart                                   | `ChartElement` (E/types.ts:678), or passthrough with `kind:'chart'` (chartEx without a renderable choice) | (b) a `chart` element when `chartRepresentable` (src/chart.ts): data, type, grouping, title, legend, labels, gridlines, axis titles and colours, and the style fields (line width, marker, grid colour, text size; editors/design-objects.md, Charts); `chart.redrawn` (approx). Otherwise (c) hard trigger, and opened anyway an SVG picture (`chart-svg.ts`, approx) |
| Chartex chart without a renderer layout | the frame's `cx:chart` part (or the fallback shape PowerPoint stores beside it)                           | (a) waterfall, histogram, Pareto, box and whisker and treemap are read and drawn by `src/chartex.ts` as an SVG picture in the theme's accents (`object.chart`); the chart stays in the file while the picture is unchanged. Not yet editable, like every chart the model cannot edit.                                                                                  |
| SmartArt                                | passthrough with `kind:'smartart'`, with `previewShapes` (E/types.ts:618)                                 | (a) a group of the drawing's shapes (`object.smartart` in the report), like PowerPoint's Convert to Shapes; the diagram stays in the file while the group is unchanged. One of our ten layouts also brings its outline, and a node op then saves new SmartArt ([smartart.md](smartart.md)). Without a drawing: (c) hard trigger.                                       |
| OLE object                              | passthrough with `kind:'ole'`, with `previewPicture` (E/types.ts:620)                                     | (a) an `ImageElement` of the preview picture (`object.ole` in the report); the object itself stays in the file while the picture is unchanged, and an edited one saves as a picture. Without a preview picture: (c) hard trigger.                                                                                                                                      |
| Other visible passthrough               | passthrough with `kind:'unknown'` and `!noChip`                                                           | (c) hard trigger                                                                                                                                                                                                                                                                                                                                                       |
| Ink                                     | `mc:AlternateContent` fallback picture (E/parse.ts:397-425)                                               | (a) as a picture, info                                                                                                                                                                                                                                                                                                                                                 |
| 3D model                                | `mc:AlternateContent` fallback picture of an `am3d:model3d` frame                                         | (a) as a picture; the model, its GLB part and its relationships stay in the file, and a moved or resized picture moves both branches ([pptx-3d.md](pptx-3d.md))                                                                                                                                                                                                        |

SmartArt drawing shapes import with their `dsp:txBody` text through the existing shape text parser.
Acceptance: `imports SmartArt drawing labels and child text from the Office fixture`.
Their child points keep their bullets as paragraph markers (as any imported paragraph does,
PowerPoint adapter additions below), never as literal text: a diagram changed and saved as
shapes writes them as `buChar` bullets. A centred or right-aligned paragraph takes its
marker indents from its `marL` and `indent`, not from where the layout put its text, so a
centred label stays centred in the whole box (2026-11-06). Acceptance: `SmartArt child
bullets are markers, saved as PowerPoint bullets`.

A diagram without a stored drawing (an empty one, as some writers leave it) is laid out from
its data. A point filled with a picture (`dgm:spPr` `a:blipFill`) keeps that picture: its
`r:embed` is read against the data part's own relationships (in either the transitional or
the Strict relationship namespace) and never against the slide's, so the node shows it and an
edited diagram saved as its shapes writes it. Acceptance: `a SmartArt node filled with a
picture keeps its picture when the edited diagram saves as its shapes`, `a point picture
the data part has no relationship for is not taken from the slide`: that point has the colour of its
layout. The picture is its point's alone, not its child's or a connector's
(`pptx-engine/tests/glad/diagram-pictures.test.ts`). One with a crop (`a:srcRect`) fills its
shape without being stretched: the crop is for the box PowerPoint gave the point, not the one
it has here (`a cropped picture of a SmartArt node fills its shape without being stretched`). A picture written into a package that already
holds the same bytes shares that part, whichever of `.jpg` and `.jpeg` each spells (the part
keeps its name and the content types stay as they were), so the picture keeps its part name
too (`a JPEG written as .jpg reuses the same picture stored as .jpeg, content types
untouched`).

### Animations

Source: `getSlideAnimations(slide)` (E/animation.ts:1110) returns `SlideAnimation[]`
(E/animation.ts:61). Find the target element by matching `spid` against `elementSpid(el)`
(E/animation.ts:128). Inside groups, match the child's `p:cNvPr id`. The target field is
`ElementAnimation` (A/types.ts:40).

| pptx                                                                                | Artboard                                                                                                           | Class                                                             |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `fade`; `appear`                                                                    | `'fade'`; `appear` with `duration: 1`                                                                              | (a)                                                               |
| `flyIn` + `direction` left, right, top or bottom                                    | `'fly-left'`, `'fly-right'`, `'fly-down'`, `'fly-up'` (it comes _from_ that side)                                  | (a)                                                               |
| `zoom`; `wipe`, `wipeDown`                                                          | `'zoom'`; `'wipe'`                                                                                                 | (a). `wipeDown` is approx (the artboard wipe runs left to right). |
| `bounce`, `flipIn`                                                                  | `'fade'`                                                                                                           | approx                                                            |
| `pulse`, `spin`, `grow`, `teeter` (emphasis)                                        | the same names (`grow` returns to its size at the end: approx)                                                     | (a)                                                               |
| `disappear`, `fadeOut`, `flyOut` + direction, `wipeOut`, `zoomOut`, `shrink` (exit) | `'disappear'`, `'fade-out'`, `'fly-out-*'`, `'wipe-out'`, `'zoom-out'`, `'shrink-turn'`                            | (a)                                                               |
| A second effect on the same shape                                                   | one more of the element's `animations` (Add Animation)                                                             | (a)                                                               |
| Media commands on a clip the browser plays                                          | `'play'`, `'pause'`, `'stop'`                                                                                      | (a)                                                               |
| `motionPath`                                                                        | `'path'` with `path` in page px                                                                                    | (a)                                                               |
| Any other preset of PowerPoint's gallery                                            | its effect in [Animation presets](#animation-presets), or the nearest of its class                                 | (a) or approx                                                     |
| Paragraph builds: one effect per paragraph (`paragraph`, `pgRg`) on a text box      | one effect with `byParagraph: true` (a range `st != end` or a shape that is not a text box: the whole box, approx) | (a)                                                               |
| Other media commands                                                                | none                                                                                                               | (c) hard trigger                                                  |

Only a complete run in text order with the same effect and one start per paragraph
becomes By Paragraph. Partial builds and paragraphs sharing clicks keep individual
targets and click groups. Acceptance in `compat.test.ts` includes
`editing a partial build keeps its paragraphs and shared clicks` and
`deleting the middle shape and copying an animated shape keep the surviving targets`.

PowerPoint's **Zoom** (preset 53, entrance and exit; 23 is its Basic Zoom) has no effect of its
own here, and its nearest is `zoom` or `zoom-out`, not a fade. A save that writes the slide's timing
again names, as animation effects played as others (Lossy on export), the effects it wrote in place of
presets it cannot write: those the engine does not know, and `bounce` and `flipIn`. Acceptance: `a Zoom
stays a Zoom when another shape of its slide is written again`, `a save names the presets it wrote as another effect, once`,
`a save names no replaced preset that
the user took off or left on an untouched slide` and, for the gallery's other effects and transitions,
`an animation of its gallery plays as the nearest of its class`, `a transition of its gallery plays as
the one it names for older versions` (`packages/pptx-artboard/tests/motion.test.ts`).

#### Animation presets

The engine writes every effect of PowerPoint's gallery with PowerPoint's own behaviours and Effect
Options (`pptx-engine/src/anim-presets.ts`). `pptx-artboard/src/anim-presets.ts` says what each plays
as here, and what each option means there (its side, axis, shape or spokes as the effect's params):

- **Exactly:** Split (`barn-door`), Wheel (`wheel`), Circle, Box, Diamond and Plus opening out
  (`iris` with its `shape`), Shrink & Turn (`shrink-turn`) and the preset motion paths, whose path data
  is played. These are also what the editor's own effects are written as. An iris off the centre is
  written as a Circle, a wheel with 5 to 7 spokes as a Wheel with one, both in the notice.
- **As PowerPoint's own frames** (2026-12-31): the 45 presets that only move, scale, turn and fade
  (Ascend, Swivel, Spiral In, Credits, Curve Up, Transparency, Blink and so on, with their exits),
  Zoom with an option, the 19 that uncover their shape (Blinds, Random Bars, Checkerboard, Dissolve,
  Peek, Strips, Wedge, Shape closing in, and the exits with these filters, Split, Wheel and Bounce),
  12 that change its colours (Fill, Line, Font, Object and Brush Color, Color Pulse, Lighten and so
  on), and the four that change the look of its text (Grow With Color, Bold Flash, Bold Reveal,
  Underline). See "The player of PowerPoint's own frames" below.
- **As the nearest effect:** every other, and one of these where the player cannot play it, such as Bold
  Flash on a shape without text as a `pulse`; one in no list fades or pulses. The import report says
  `animation.effect`, approx.
- **Round trip:** such an effect keeps its preset as `ElementAnimation.pptxPreset`
  (`class:id:subtype`, PowerPoint's own ids, such as `entr:3:5`; a motion path's as `path:1:0`). Export
  and a save that writes the timing again write the preset itself, so PowerPoint plays it as before.
  A changed side or axis is written as the option that names it; another effect, a changed path, a
  setting the preset has no option for, or a length for one that only sets a look (Bold Reveal) drops
  the preset, and the effect is written as itself (`a preset that cannot say what was changed gives
way to the effect itself`). The amount of a Transparency other than 50 % is not in PowerPoint's ids
  and stands for the subtype (`emph:9:75`).
- By Paragraph takes lines of one preset with the same options only (`paragraphs with other options of
one preset stay apart`).
- **Kept as the file has them** (`src/file-effects.ts`): an effect that no preset says whole, one of
  PowerPoint 97 to 2003 (Crawl In, Flash Once, Thread) or one set otherwise than the gallery's (a repeat,
  Auto-reverse, letters one by one, another amount). The import gives it an id, a digest of the effect,
  after a `#` in `pptxPreset`, and remembers under it (`PptxSource.effects`, handed on by every save) the
  effect and the animation it was read as. An animation with that id that does what it was read as is
  written as the file had it, wherever and whenever it plays now; one that does something else is
  written as its preset or effect, and the first save to do so names it. So does the first save of one
  pasted from another deck, whose effect this file does not have. An effect on a paragraph
  or another part of its shape is always written from the page, as the parts may be others by now, and a fresh Export has no file to take one from.

  What follows a repeated effect starts on the page after its repeats (`what follows a repeated effect
waits for its repeats`). Acceptance: `a preset the gallery no longer has, and one set otherwise in
the file, keep their XML in a slide written again`, `an effect with a repeat, Auto-reverse or another
amount goes with what it does, not with its place`, `a repeat stays beside a By Paragraph build, and
goes with a notice when its path is another on a wider slide`; `tests/file-effects.test.ts`: `of two
effects that do the same, the one deleted is the one that goes`, `of two effects that do the same,
each keeps its own repeat in another order`, `a copied object’s effect is the one it was copied from,
on another slide too`, `an effect changed or deleted comes back as the file had it when that is undone
after a save`, `an effect pasted from another deck is named, as its repeat stays behind`.

**The player of PowerPoint's own frames.** An animation with such a preset keeps the nearest effect as
its `effect` (what the panel names, older versions play and other formats get), and the page's timeline
is compiled from the preset's own time nodes instead (`presetEffect`,
`packages/artboard/src/animation/preset-player.ts`), so the show, the presenter view, the previews, the
video, HTML, HyperFrames and Remotion exports and the CLI's pages all play the same keyframes.

- The frames are the engine's reading of the time nodes (`pptx-engine/src/anim-behaviors.ts`), taken
  when the timeline is compiled, as many depend on where the shape stands on the slide: Spiral In comes
  from the slide's corner, in a group and in a turned one too. `pptx-artboard/src/preset-player.ts` samples them 120 times a second of the
  effect's own length and keeps the keyframes that linear interpolation cannot do without. A width or a
  height that changes alone is the frame field `wh`, along the shape's own sides
  ([motion/build-batches.md](motion/build-batches.md)).
- It loads with the show, the panel or the export, and only for a deck with such a preset (capability
  `pptxPlayer`, [architecture.md](architecture.md)): the show waits for it. If it cannot load, the
  nearest effects play.
- An animation whose effect or parameters were changed, or that was given an easing or a loop, plays as
  its own effect. With less motion an entrance or exit fades and an emphasis is left out, as others are,
  but Transparency and the text styles keep their end.
- A shape stays where its effect leaves it: above the slide after Credits.
  Going back to a slide shows it there too. An emphasis changes nothing before it starts.
- **Reveal filters** (`pptx-artboard/src/preset-masks.ts`) are one clip polygon (the frame field
  `polygon`), drawn with the outlines of the effects and page transitions of the same names. An
  exit hides what the entrance of its filter shows. Under Peek the mask stands still while the shape
  slides, along its own sides. The file names a filter and nothing else, so what follows is chosen here: 6 blinds, 8 by 6
  squares, 32 random bars, 16 strips, 20 by 15 speckles in 12 steps, and the filter lying along the
  sides of a turned shape. A line without height or width has nothing to clip: it plays its nearest
  effect and is listed.
- An emphasis or exit shows nothing of itself before it starts, so an entrance before it plays whole.
- **Colours** (`src/preset-colours.ts`) use the colour keyframes `fc` and `sc`: the fill or text colour
  and the outline of the element, mixed in RGB towards the deck's own theme colour
  (`TimelineContext.scheme`), or turned and moved in HSL. A shape with text is a group here, and its
  shape and text each play the preset. A gradient or picture has no colour to change, and a preset with
  another colour than the gallery's is kept but not read: both play as their nearest effect and are
  listed, as is a theme colour in a deck whose theme cannot be read. A paragraph's plays as its nearest
  too: colour keyframes paint a whole element. Two colour effects on one shape each start from its own colour.
- A Remotion project writes the effects that move, scale, turn and fade, a width or height that changes
  alone (Stretch, Swivel) too, along the shape's own sides ([video.md](video.md), 13); an element with
  any other motion stays still there and is listed.
- **Letters** (2026-12-31, `src/preset-letters.ts`; size budget 350 source lines): on text, a preset
  whose node waits between letters (Drop, Flip, Whip, Shimmer, Wave with their exits, Grow With Color,
  Brush Color, Underline, Bold Reveal) plays on each letter, that much after the one before. Its run is
  the effect's length for each letter, so the step, and what follows it, last until the last letter is
  done. The letters are the segments the text effects already have (`Step.seg`, by grapheme), so the
  show, the video, GIF and HTML exports play them as they play those. A text is cut once, by
  `segmentText` over all of it: the timeline counts those segments, and the page and both project
  exports take the spans of each from `Pieces.wrap`. A word in two styles is one segment of two spans;
  a joiner (U+200D) keeps the joined forms of Arabic letters parted by them.
- **The letters of a shape's text** (2027-01-01): a shape with its text where PowerPoint lays it out
  (`textInShape`) is a group of the two (Decisions 6);
  its shape plays the preset as one and its text by letters inside it, each on its own box, as the
  children of a group play an effect (`MotionEffect.members`). The group's step lasts until the last
  letter is done, so an exit takes nothing away before. Any other group moves whole, and so does a
  shape that more than one entrance shows, or that comes back after an exit: its children would stay
  hidden until their own entrance.
- **Letters together** (2027-01-01): an effect whose node plays letter by letter without a wait, and that
  turns, slants or changes the size of what it plays on (Swivel, Grow & Turn, Stretch), plays on every
  letter at once, each about itself, in a text box and in a shape's text. One that only moves (Ascend,
  Peek In) plays the text whole, as its letters would go together; it stays in the import report, as
  each letter would start from its own place.
- **Letters as the file sets them** (2027-01-01, `src/file-letters.ts`): Effect Options can animate the
  text of any effect by letter or by word. The id of such an effect ("Kept as the file has them") begins
  with what it says, `#l50x…` a letter every 50 ms and `#w37p5x…` a word every 37.5 ms, so the page plays
  it so: a preset with its own frames, and Fade, Fly In, Zoom and the other effects of the page that are
  plain keyframes with theirs, on each letter or word of a text box or of a shape's text. Played whole,
  as before: letters from the last to the first, a motion path, an effect on a paragraph, warped text, a
  colour change set otherwise than the gallery's, and an effect imported before this.
- **Text styles**: three frame fields of a letter, `fs` (a factor on its size), `fw` (1 bold, −1
  regular, 0 its own) and `ul` (1 underlined), and its colour `fc`. Such letters stay inline
  (`SegmentPlan.i`), the space after each with it, so the browser lays the text out again as it grows,
  and its underline runs on through the spaces. Bold Flash changes all letters at once. What they leave
  changed stays, under a later effect of the same text too; with less motion it is there at once.
  A shape without text has none to change and plays the nearest effect (Grow With Color its fill).
- The video takes a picture of such text for each frame while it changes, and one of how it stays. A
  Remotion project writes each letter's style, and a HyperFrames composition each letter's keyframes.
- A letter's own size and place, which Drop, Flip, Whip and Shimmer reckon with, are not known before
  the text is laid out: it counts as half its font size wide and 1.2 times as high, in the middle of its
  text box. A letter keeps the colour it has until its turn; then a run with a colour of its own takes
  the preset's from the text box's.
- An automatic By Paragraph build is written with the letters' wait in the delay of each later paragraph,
  and read back as one build.
- Known limits: a paragraph moves as if it stood where its text box does. So an effect on a paragraph,
  on a group other than a shape with text, and one set otherwise than the gallery's stay in the import
  report. The time nodes in the file are the only reference: no recording of PowerPoint was compared.

Acceptance (`packages/pptx-artboard/tests/preset-player.test.ts`): `before the player has loaded, and in
a deck without such a preset, the nearest effect plays`, `every preset that moves, scales, turns and
fades plays the time nodes of the file (%s ms)`, `Ascend, Grow & Turn, Basic Swivel and Blink are where
their formulas say`, `a shape stays where its effect leaves it: Credits above the slide, Transparency
half seen`, `Spiral In starts at the corner of the slide wherever the shape stands, in a group too`, `a
turned shape stretches along its own sides`, `every preset with a reveal filter uncovers its shape from
nothing to all, or back`, `what an exit hides is what the entrance of the same filter has shown`,
`Blinds, Checkerboard, Strips, Shape and Wedge show what their filters name`, `Peek In slides its shape
up behind the edge of where it stands`, `a direction changed here plays, and is saved, as the option that
names it`, `Transparency plays and saves the amount of the file`, `a colour preset takes the deck’s own theme
colour, mixed in RGB, and keeps it`, `Complementary Color and Darken turn and move the shape’s own colours
in HSL`, `a shape with text and a text box change the colours they have`, `without the colour it changes,
or with another than the gallery’s, the nearest effect plays`, `ungrouped, every child takes the colour preset, whether the player has
loaded or not`, `an exit waiting for its turn leaves the entrance before it alone`, `a colour preset on a
paragraph, and a reveal of a flat line, play as their nearest`, `Peek slides a turned shape along its own
sides, behind its own edge`, `a square Dissolve has shown stays`, `a theme that cannot be read lists the
presets that name its colours`, `in a turned group a shape travels along the slide, not
along the group`, `an emphasis waiting for its turn leaves the effect before it alone`, `an effect changed here, or given an easing or a loop,
plays as its own`, `less motion makes an entrance a fade, leaves an emphasis out and keeps what stays`;
`tests/preset-letters.test.ts`: `%s plays the time nodes of the file on each letter, one after the
other`, `a text style stays, under a later effect of the same text too, and at once with less motion`,
`what follows a preset played by letters waits for its last letter`, `a By Paragraph build of letters
keeps its paragraphs apart in the file, and comes back as one`, `a letter that waits keeps the colour it
has: its run’s, or an earlier effect’s`, `what follows a text style on a shape with text waits for its
last letter`, `a shape with text plays as one shape, and its text letter by letter inside it`, `%s, which has no wait,
turns each letter about itself, all together`, `a text whose letters would only move together plays whole`, `a turned text moves its letters
along the slide, and warped text plays whole`, `a text style on a shape without text, on a group and on
a paragraph`, `a preset of letters is saved as the file had it`;
`tests/file-letters.test.ts`: `an effect of ours set to play by letter does, and keeps its XML in a slide
written again`, `Appear by letter types the text`, `a preset waits between its letters, or its words, as
the file says`, `a share of the duration between letters is not rounded`, `a shape and its text are wiped
from the side the file says`, `what the page cannot play by letters plays whole: a path, letters from the last, a shape`;
`packages/artboard/src/animation/text-looks-dom.test.ts`: `each is an inline span with the space after
it, and waits for its turn`, `a space that begins a run goes with the letter before it`, `by word, each word changes at its own
time, in whatever styles it is`, `a joined word in two styles is one segment, its letters keep their
joined forms`, `a later
effect of the text, by letters or whole, leaves them their look`, `letters that go back to their own look leave the text as it was`;
`packages/artboard/src/export/video/text-looks.test.ts`: `one picture shows how they stay, and a later
effect of the text plays on it`, `letters that go back to their own look leave the text at rest`;
`packages/artboard/src/components/dialog-load-failure.test.ts`: `a show with PowerPoint’s own effects
waits for their player, and starts without one that cannot load`; `show-player.test.ts`: `a second
show, whose code is loaded, waits for the player too`;
`packages/artboard/src/animation/before-start-dom.test.ts`: `what an effect leaves changed is still so
on a page gone back to`; `packages/artboard/src/export/hyperframes/turned.test.ts`: `an own rotation
stays in every transform the keyframes write`.

Acceptance (`packages/pptx-artboard/tests/anim-presets.test.ts`): `every preset, with its options, plays
as an effect of its class and is saved as it was`, `every preset path keeps its name while its path is
the same`, `%s %s plays as %s %j, exactly`, `%s %s plays as %s %j, its nearest, and stays itself`, `a
changed side writes the option that names it, and another effect its own preset`, `an iris off the
centre is a Circle, and a wheel with five spokes a Wheel, both listed`.

The play order follows the main sequence:

- `onClick` starts a new click step: `trigger: 'click'` and `order = step`.
- `withPrev` and `afterPrev` join the current step: same `order`. An effect starts when the file
  says: the delays of its time node and of the nodes around it, up to its click (PowerPoint puts what
  comes after an effect in a node that starts at that one's end, so an effect's own delay is only a
  part). `delay` is counted from the start before it, in painting order: one that starts before the
  object painted under it has a negative delay, which the player and a save know (2026-12-31;
  `effects of one click that play in another order than their objects are painted keep their starts`,
  `an effect after another one keeps its own delay in PowerPoint's own timing`). A chart's growing parts
  are counted too, on the page and in the file (`what plays after a %s chart that grows on the same
click keeps its start`).
- `withPrev` and `afterPrev` before the first click go to `trigger: 'auto'`. Effects of one `order` play
  as their objects are painted, so where the file plays the automatic ones in another order (a narration's
  sound lies on top and plays first) each gets an `order` of its own, 0 the last (2026-12-31; `automatic
effects that play in another order than their objects are painted keep their starts`).
  An effect repeated for a time (`repeatDur`) keeps the file's XML, as one repeated a number of times does.
- `durationMs` and `delayMs` copy directly.

**Triggers** (2026-12-24): effects that a click on an object starts are sequences of their own
(`nodeType="interactiveSeq"`, started by `evt="onClick"` on a `p:spTgt`). They import as the main
sequence does, each effect with trigger `click` and `clickOn`, the object's element
([editors/design-slide-tools.md](editors/design-slide-tools.md), Effects started by a click on an
object). A slide's timing written again writes them from the model, one sequence per object, after
the main one; an object written as several shapes (a flattened group) is clicked on its first.
PowerPoint starts no effect of a slide by a click on a shape of its master: the derived master never
takes such an object (editors/design-editing.md), and where the deck's own master draws it, its
effects are plain click steps and the notice has the animation effect `trigger` (`the same button on
every slide keeps its effects, and one the master draws is named`). Two kinds are not
imported and are kept in the file: the sequence PowerPoint writes for every clip, a click
on the clip that plays or pauses it, which the clip's own player does; and one that starts
otherwise (a bookmark in a clip), on an object the import skipped, or with an effect that would be
lost or that repeats or plays back again, whose effects the
import report lists with their slide (`animation.trigger`, lost, one count per effect).

**Kept sequences.** The import and each save record the sequences the model has by their time
nodes' ids (`PptxSource`, `triggers`); any other is kept, also beside one of the model that the
same object starts. A save holds the kept ones while it writes the slide, then lets each go on with
the shapes its elements are now (grouped, ungrouped, written again), the first where one is several,
and with its effects' entries in the build list.
It loses the effects on elements that are gone from the slide, and goes with the object that starts
it or with its last effect. The save's notice then has the animation effect `trigger` (Lossy on
export), as when an element became several shapes; a clip's own click to play goes with its clip
without one.

A timing PowerPoint 2010 wrote in two versions (`mc:AlternateContent`) is read from the first; written again, one version is
left unless something kept in it needs the newer PowerPoint. An effect that goes takes its build
entry (`p:bldP`) along. Acceptance
(`packages/pptx-artboard/tests/triggers.test.ts`): `effects started by a click on an object import
with it`, `a save writes the sequences again when a shape in them is written again, and keeps their
bytes otherwise`, `an exported deck has a sequence for each object, with its sounds, paragraphs and
builds`, `the last effect taken off leaves no empty timing`, `a deleted object leaves its effects
plain click steps`, `a sequence that something else than a click starts is listed as lost and
kept`, `a kept sequence follows a shape that is written again`, `a kept sequence follows a shape in
a group that is written again`, `a repeated effect is listed as lost and kept with its repeat`,
`goes with the last shape it plays, and the save says so`, `goes on when its button or its answer is
grouped`, `keeps the build entries of its effects when the timing is written again`, `a fresh export
makes a group in a group the object to click on, by its first shape`, `stays beside a new sequence of the same button, over several saves and an import`, `is there
after any edits unless its shapes are gone, and never goes unsaid` (random edits), `a
timing PowerPoint 2010 wrote in two versions is read and written once`, `both versions stay while a
kept effect needs the newer PowerPoint`, `a first effect of the slide itself goes beside the sequence
of an object`, `a group put in a group is still the object to
click on, over two saves`, `an object written as several shapes is clicked on its first`; `tests/motion.test.ts`: `the import report names the slide of a
click-triggered animation, and a save keeps it`, `a clip's own click to play, which PowerPoint
writes for every video, is no trigger`.

Sounds: an effect's `p:subTnLst` sound (`p:sndTgt`) and a transition's `p:sndAc` import as
`ElementAnimation.sound` and `Page.transitionSound` and export the same way
([sound-effects.md](sound-effects.md), PowerPoint).

Point builds keep their series and category indices and click groups in PowerPoint.
Slides approximates their appearance on the whole chart. Only a background followed by
category steps starts chart-grow. Acceptance in `compat.test.ts` includes
`editing a point build keeps each chart point on its own click`.

Chart builds: a slide's timing written again holds one `p:bldGraphic` per build of a chart by
category or series. A build whose chart background is not animated starts at its first category
or series and says `animBg="0"`. A `p:bldGraphic` goes when nothing in the timing animates its
chart any more, whether the build was removed, replaced by one effect on the whole chart, or the
chart deleted. Acceptance (pptx-engine `animation-chart-build.test.ts`): `a build by category
without its background step keeps its bldGraphic when another animation changes`, `a removed chart
build takes its bldGraphic along when other animations stay`, `the written build lists follow the
schema`.

### Threaded comments

PowerPoint 365 keeps its comments in a part of its own (relationship `…/office/2018/10/relationships/comments`).
They open as comments marked `readOnly` (decision 2026-12-31): author (`ppt/authors.xml`), time as
written (the file names no time zone), text, replies, and `resolved` for the statuses `resolved`
and `closed`. A thread's place is `p188:pos`, from the corner of the shape it is on or of the slide;
without one, the pane's own place. The Comments pane shows them without Delete, the comment ops
refuse to answer, resolve or delete them, and `slides read --full`, `design read` and their MCP tools
list them with `readOnly: true`. Likes, tasks and formats are not shown.

A save leaves the part as it is, and it goes only with its slide. A page that comes without the part (a
new file, or a deleted slide brought back after a save) has them written as classic comments, as
replies are. In a `.glad` they are ordinary comments. Acceptance: `threads of PowerPoint 365 open
read-only, and a save keeps their part`, `a slide brought back after a save has its own thread, not that of
one that looks like it` (`packages/pptx-artboard/tests/comments.test.ts`), `a thread of
PowerPoint 365 has no Delete` (`CommentsPanel.test.ts`), `slides read --full lists the threads of
PowerPoint 365 as read-only` (`packages/cli/tests/pptx.test.ts`).

A person whose last comment goes, with it or with its slide, leaves the deck's author tables
too, account included (`an author goes with the last comment of theirs, and the others stay`,
`a deleted slide takes the authors only its comments had, PowerPoint 365's too`,
`packages/pptx-engine/tests/glad/deleted-content.test.ts`).

### Hyperlinks

Element links come from `getSlideLinks(opened, slideIndex)` (E/hyperlink.ts),
which pairs each linked element with its `LinkTarget`. A shape without fill, line and text is
left out, but one with a link is an area to click and comes as a transparent shape (`an area to
click without fill, line or text opens with its link`):

- `{kind:'url'}` → `{ url }`, kept only if `safeLinkUrl` (A/utils/links.ts) accepts it;
- `{kind:'slide', slideIndex}` → `{ page: pages[slideIndex].id }`;
- `{kind:'action'}` `firstslide`, `lastslide`, `nextslide`, `previousslide`,
  `lastslideviewed`, `endshow` → `{ show: 'first' | 'last' | 'next' | 'previous' |
'last-viewed' | 'end' }` (a run: `href` `show:<step>`), written back as the same action
  (src/show-links.ts; editors/design-editing.md, Slide links).

## Model extensions (class b)

These are the artboard model changes this mapping needs. Each one is optional and absent
by default. They come with schema 3, a `parseGladOfficeFile` migration (3 reads 1 and 2) and
`sanitizeExtras` checks (A/export/gladoffice-file.ts:59). The renderer, the SVG, PDF and HTML exports
and the editor all have to honour them. They are listed by visible impact.

1. `Page.notes?: string`: speaker notes. It is being added by 8b step 1 (see the "Slides
   layout" section of `editors.md`), so it does not need schema 3 here.
2. `TextElement.verticalAlign?: 'top' | 'middle' | 'bottom'`: titles.
3. `TextParagraph.align?`, `listStyle?`, `level?`, `lineHeight?`, `spaceBefore?`,
   `spaceAfter?` (px). `TextParagraph` is an object for exactly this purpose.
4. `ShapeElement.path?: string` (with `fillRule?: 'evenodd'`): an SVG `d` in the
   0 0 100 100 viewBox, which overrides `shapeId`. It covers custom geometry, all
   presets, and bent and curved connectors.
5. `Page.hidden?: boolean`: present mode skips the page.
6. `TextRun` `baseline?: number` (%) and `link?: ElementLink`.
7. `ImageElement.stretch?: { l, t, r, b }`: PowerPoint's crop, stretched over the box (done).

## Saving onto the original

A deck opened from a `.pptx` saves onto that package instead of a blank one, so
everything Slides does not change keeps its bytes. With no edits the saver returns the
original package byte for byte (`untouched slide settings`, `untouched inspector fields`).
Every attribute the engine reads or
patches is found in either quote style (XML allows both): comments, animations, layout
and master names, placeholders, header and footer switches, colours, pasted relationships
and offsets, content types. Acceptance: `comments, animations, layout and master names,
colours and footers read the same in either quote style`. The thumbnail and `app.xml`'s lists of
titles and links go once the deck changed (office-hidden-data.md, Every changed save).

Export › PowerPoint (and the workspace control's `exportAs('pptx')`) of such a deck writes
through the same save onto the package, so what the editor shows but cannot edit (a
chart it draws as a picture, an OLE object) stays what it is in the exported file; only
a deck or design with no `.pptx` behind it is written from scratch (`exportPptx`).
Acceptance (`packages/artboard/src/mount.test.ts`): `a deck opened from PowerPoint exports
PowerPoint onto its own file, keeping what it cannot edit`.

A layout renamed by the agent (`renameLayout`) gets its new name in its part's
`<p:cSld name>` (written literally, whatever the name holds), on every later save too.
A layout the agent added (`addLayout`; agent-editors.md, Slide masters and layouts) is
written into the package before the slides (`writeAddedLayouts`), as the fresh export
writes one (Slide master and layouts on export): a new `ppt/slideLayouts/slideLayoutN.xml`
part with its shapes, its placeholders (the master's text styles, with the font, colour,
size, weight and alignment of the placeholder's first level in its own `a:lstStyle`, all of
them, since the save keeps the master part's text styles as the file has them whatever the
deck's master now says) and its own background when it has one, its relationship to its master (the one it stands under in Slide Master
view; one that is no copy goes under the first), that master's
relationship and `p:sldLayoutId` (the next free id of the range master and layout ids
share) and a content type override. A layout copied from one of the file's (its
`copyOf`, which `addLayout` with `copy` records, the first one's for a copy of a copy; also when
that one is deleted in the same save or was taken out by an earlier one) is a copy of
that part instead, and one an earlier save took out, back by an undo, is that part again, kept in
the source map (`removed`) with the parts it used: date, footer and slide number boxes, a content
placeholder's kind and whatever else the deck does not hold stay. Only what the deck changed is
written into it: the name, the background, moved, deleted, changed and new shapes and placeholders;
the stacking order; a changed date, footer or slide number box is only moved, and is in the export
notice as a text left out. A layout without `copyOf`, or whose source is neither in the file nor
in the source map, is written anew: nothing is guessed, and its date, footer and slide number boxes
are in the notice. From there on the save goes by the part: each layout
id that is not its part's path (`custom-<n>`) is read as that part, on this save and on
every later one (the source map keys the part to the layout page, whose id no other added
layout ever has; the deck as saved and the deck now are each read by their own layout
pages, so a `custom-<n>` removed and one added since are two parts). A slide moved onto the
new layout shows its shapes from the layout, as a new slide does, without a copy of its
own, unless it hides the master's shapes (the user hid them, or an earlier save wrote them as
the slide's own): then it writes the shown ones as its own, on every later Change Layout or undo too
(`Change Layout, saved and undone, keeps the master shapes over the next save`). A layout the agent
deleted (`removeLayout`) takes no slide on this save, not even a new page that follows a
slide on it (that page goes on the first layout), and leaves the package with its
relationship, its `p:sldLayoutId`, its content type and the pictures only it used. A fresh
write would lose what Slides does not model (document properties, charts, other masters,
custom XML), so it is never used for this. The parts written pass the OOXML schemas
(`tools/ooxml-validate`, no new problem against the original). Acceptance
(`packages/pptx-artboard/tests/master-ops-export.test.ts`): `an opened PowerPoint file
keeps layout renames and master edits over two saves`, `an opened PowerPoint file writes
an added layout as a new part and removes a deleted one, save after save`, `a layout
removed and added again between two saves is a new part, never the old one`, `a deleted
layout is not kept for a new page that followed a slide on it (review r1)`, `an added
layout's placeholder keeps the font, colour and size it differs from the master by`, `an
added layout's placeholder is styled against the master as the file has it (review r2)`, `a
slide moved between custom layouts sharing an id across saves goes on the new one (review
r2)`, `a slide with the master's shapes moved onto a new layout still shows the layout's
(review r2)`, `a slide duplicated as another moves onto an added layout keeps what only its
file has`, `a copied layout has the frame its original's title takes from the master`, `an
added layout's picture leaves the file with it, and an undo after the save writes both
again`, `a deleted layout undone after the save has its part again, date, footer and content boxes
included`, `a copied layout has every placeholder of its original, and the changes made to the
copy`, `every layout copied and recoloured keeps its placeholders, its source deleted in the same
save or not`, `a copy of a copy keeps the placeholders of the file, in the same save and after
one`, `a copied layout has its shapes in the order the deck has them`, `a date, footer or number box
a layout cannot keep, or whose change it cannot take, is in the notice`.

- **Source map.** `importPptx` also returns, per page, the slide part it came from
  (`ppt/slides/slideN.xml`) and, per top-level element, the `p:cNvPr id` (spid) of its
  engine element, or `decoration` for master and layout shapes. One engine element is one top-level artboard element (a shape with
  text is one group; a table is one table; a chart is one picture). Each element in a
  top-level PowerPoint group, in nested groups too, also gets the spid it has in its group
  (`children`); a child a save wrote again maps to the shapes it became. On Ungroup,
  the save lifts the original children onto the slide and patches them there by those ids.
- **Shapes that share an id.** A file may give several shapes of a slide one id (pandoc does).
  Import and save then see each with an id of its own (`shape-ids.ts`): the first in document
  order keeps it, since animations, connectors and comments name that one; each other gets a
  free id, children of groups too, and so on masters and layouts. The two branches of a
  markup-compatibility block are one shape. A shape of a damaged deck without its `p:cNvPr` gets
  one, with a free id (`a shape without its id, alone or in a group, is changed and deleted as
itself`). On an edited slide the first shape with a given
  `a16:creationId` keeps it and each other shape with it gets a fresh GUID
  (`a group and its child keep separate creation ids after an edit`, `save-in-place.test.ts`).
  The save writes the new ids only on a slide that
  it writes; on the others the Office repair of the finished file separates them. The command line and MCP server use the same
  function before they list or edit, so `slides read`, `slides audit` and `slides apply` name every
  shape apart. Acceptance (`packages/pptx-artboard/tests/shape-ids.test.ts`): `moving or deleting
shape %i of three with one id leaves the others`, `a slide nobody edited keeps its bytes, and an
edited one has no shared id left`, `a second save, onto the first, still finds each shape`,
  `animations and connectors stay with the first of the shapes`, `a child of a group with the id of
another shape is changed alone`, `both branches of a markup-compatibility block keep one id between
them`, `a master shape is moved or deleted alone`; (`packages/cli/tests/slides-shared-ids.test.ts`)
  `slides read names each of the shapes that share an id, and apply changes the named one`,
  `a dry run and a refused batch write nothing`, `a layout's shapes too`, `the audit names the same shapes`.
  `runTxn` itself refuses an id that several shapes have (a copy can also share its original's
  creation id) and names each of them, so no op changes the first one unasked
  (`packages/pptx-ops/tests/glad/repeated-ids.test.ts`: `an op on an id that several shapes have is
refused, with the id of each`).
- **Chart workbooks.** A chart of the file has a workbook, which PowerPoint's Edit Data opens;
  it may hold formulas, formats, other sheets and macros. One rule for Slides and Design, the
  CLI and MCP (`packages/pptx-engine/src/glad/chart-book.ts`), whenever a chart is written again:
  - A change that is not of its data (title, colours, type, axes) leaves the workbook as it is,
    byte for byte, and the chart keeps its references and the values stored with them.
  - A blank series value is null. Its index has no cache point and its workbook cell is empty.
    Acceptance: `setChart keeps gaps distinct from zero when rebuilding a chart`.
  - Changed data go into the cells the chart refers to, in an `.xlsx` or `.xlsm`, when every
    changed part refers to one plain row or column. Only cells whose value changed are written; a
    changed one that held a formula holds the value. New categories and series take the cells
    next to the others when those are empty; the cells of removed ones are emptied; the table
    around the data follows. The stored results of the workbook's formulas are removed, and
    Excel works them out when it opens; a text no cell shows any more goes too.
  - Each save puts the data into the workbook as it was before the first save that changed them
    (`PptxSource.firstCharts`, for as long as the file is open), so Undo after a save brings back what
    a value was written over, a formula, an emptied cell or a replaced workbook. After a reopen
    there is nothing to undo, and a value written over a formula stays a value.
  - Otherwise (an `.xls` or `.xlsb`, a linked file, a shared or array formula or other content in
    the way) a new `.xlsx` with only the chart's values replaces it. The app's notice counts
    it (Lossy on export), and `setChart` answers with a `warning`.
  - A rebuilt chart writes the label and primary value axis formats separately with
    `sourceLinked="0"` so the workbook cannot override the displayed codes.
    Acceptance in `chart-books.test.ts` includes `a title edit keeps percent labels and value ticks`
    and `a chart without formats keeps plain values`.
  - When only values, names and category names changed, as many as before, the chart part stays too,
    but for them (`setChartData`, `glad/chart-text.ts`): label formats, gap widths, tick marks and
    whatever else the model has not, also beside a new workbook. Any other change writes the part
    from the model, as do a bubble chart and categories in several levels. A cleared name or category
    is an empty cell and no point in the chart, which keeps its reference; a cleared heading of a
    table, which Excel needs, means a new workbook. A chart without any value stays a chart on import.

  A ChartEx title or legend edit changes only that element. Values without category labels
  need no category dimension. Replacement data keep waterfall subtotals at surviving indices.
  Acceptance: `setChart edits only the ChartEx title or legend`, `setChart keeps unlabelled observations`,
  `setChart keeps waterfall subtotals that still have points`, `moving a ChartEx picture keeps its chart part`.

  Another chart that uses the same workbook keeps it as it was, and a workbook whose part name
  another chart has been given meanwhile takes a free one.

  In the app the workbook belongs to the chart, not to its place: an imported chart element
  carries a mark (`extensions["com.gladoffice.pptx"].chart`), which every copy of it has too.
  Written again on its slide or another, in or out of a group, a chart starts from the workbook of
  the element with its id in the deck it is saved onto, a copy from that of the element it is a copy
  of (`packages/pptx-artboard/src/chart-books.ts`), and has a part of its own. A marked chart whose
  file is not at hand (exported from a `.glad`, or pasted without its parts: Objects of a pasted
  slide, below) gets a new workbook, and the notice counts it; a chart made in the app has no other to lose. A chart of a slide master or
  layout is no element, on slides or in Slide Master view: a save keeps its parts as they are.
  Acceptance
  (`packages/pptx-engine/tests/glad/chart-book.test.ts`): `stays byte for byte, with its
references, when the title, colours, type or axes change`, `gets the changed values in its cells;
its other sheets, formulas and formats stay`, `takes new names, a new category and a new series,
its table with them`, `has empty cells for cleared names and categories, as the chart has, and takes
new ones`, `is replaced for a cleared name, as a column of a table has one, and shows nothing old`,
  `is replaced, and that is said, when new data would need %s`, `of a copied
slide's chart is edited apart from the original's`; (`tests/save.test.ts`) `a chart whose data
changed gets them in the cells of its workbook, save after save`, `a chart whose title changed
keeps its workbook, and an .xlsb is replaced, and that said, only for data`; (`tests/save-group.test.ts`)
  `a chart changed in a group keeps its workbook`; (`tests/chart-books.test.ts`) `after %s, a save and
Undo, a chart has the workbook of the file again`, `a workbook that new data replaced is back when they
are undone, and is said to be lost once`, `Undo brings a formula back in a copied chart, a deleted one,
and one pasted into a new deck`, `new values and
names leave all else of a chart as the file has it, with its workbook or without`, `cleared %s of a
chart stay cleared, and typed again keep its look`, `whatever is moved,
grouped, copied or undone, each chart has its own workbook`, `a chart of a layout is no element, so
its part and its workbook stay`, `a chart pasted from another deck has a
new workbook, and the save says so once`; (`packages/pptx-ops/tests/glad/ops.test.ts`)
  `setChart takes a chart in a group, and warns when its workbook could not be kept`.

- **Plain edits in slides apply.** Sending the same speaker notes, box coordinates or
  plain paragraphs of a shape or table cell leaves the original parts alone. A plain
  paragraph with a word changed inside a run keeps the surrounding runs and their
  formatting. Explicit formatting still applies. Acceptance in
  `packages/pptx-ops/tests/glad/retain-format.test.ts`: `the same notes keep their formatting`,
  `the same box keeps its rotation and original XML`, `%s leaves identical text untouched`,
  `%s keeps the runs around a changed word`.
- **findReplace in one element.** The op's `elementId` is an id `slides read` gives, on the slide
  `slideIndex` names, which it needs; one that is not there, or that several shapes have, is refused
  as in every op (`packages/pptx-ops/tests/glad/ops.test.ts`: `findReplace takes the id that slides
read gives, on its slide only`).
  Across links, common ends stay in their runs. Skip a change whose middle spans different
  targets. Acceptance: `findReplace keeps linked words on their own targets`.
- **Hidden objects.** `hidden="1"` on `p:cNvPr` (PowerPoint's Selection pane), and on the
  `p14:cNvPr` of ink, is the element's
  `hidden` (Layers, Hide), on groups and on objects in them, both ways (`hidden.ts`). Hiding or
  showing an object of the file changes that attribute alone, so a chart keeps its workbook; a new
  hidden object is written, hidden. Pictures, PDF and the show leave it out as before. The editor
  opens the deck with `includeHidden` so slides, masters and layouts have editable hidden shapes
  with their original XML. By default the engine skips them when rendering
  (`tests/hidden.test.ts`: `includeHidden reads a hidden group and its child without changing their XML`).
  PowerPoint cannot hide a group written flattened: its children are hidden each. Master
  graphics hidden by Hide background graphics are not written, and hidden shapes of a master
  or layout are listed in Slide Master view as hidden, where they can be shown again, and are on no
  slide (`tests/masters.test.ts`: `are listed in Slide Master view as hidden, and drawn on no
slide`, `are kept byte for byte, and one shown and moved is shown there and on the slides`). Acceptance
  (`tests/hidden.test.ts`): `hiding an object keeps it in the file, hidden, and changes nothing
else of it`, `new hidden objects are written hidden, on a save and in an export`, `the file's own
hidden objects open hidden, and an edit keeps their bytes`, `hiding or changing one object of a
group leaves the group and the others`, `ink is hidden for PowerPoint, which shows the ink, and in
its picture`, `locking an object does not write it again`.
- **Snapshot.** The editor keeps the document as loaded (after the store normalised it)
  and compares pages and top-level elements with a canonical deep equality (key order
  and undefined keys do not matter), so an edit that is undone counts as unchanged.
  Showing a slide is no edit either: the comparison (`canonical`) leaves out what the canvas
  measures and stores in an element (a picture's natural aspect, the height of a text box that
  fits its text, the scale of one that shrinks it (`text typed and taken back in a box that shrinks
it leaves the scale it had`), a 3D model's drawn poster), wherever the element is: on a slide, in a group,
  among the layout's graphics, on a master, in a copied slide. A glued connector that only
  followed such a height is as it was, a hundredth of a pixel aside, as each routing rounds its
  free end anew (`unrouted`; `a connector with a free end that followed a box shown at several
heights is not edited`). Typing that makes a box grow is an edit: the
  box's frame takes the new height in place. Acceptance (`tests/save-looked.test.ts`): `showing a
slide changes nothing of it in the file`, `text typed on a slide that was shown leaves its embedded
object, and its box takes the new height`, `an embedded object moved after it was shown stays an
object`, `a slide duplicated after it was shown keeps its embedded object`;
  (`tests/save-group.test.ts`) `a group that was shown and scaled keeps its objects, nested ones too`.
  An embedded Excel or Word object whose picture is changed in more than its frame, or copied, is
  a picture in the file, and counts in the notice among those saved as pictures (`an embedded object changed in
more, or copied, is a picture, and the save says so`).
- **Objects of a pasted slide** (`packages/pptx-artboard/src/carried.ts`). A slide pasted where its
  file does not have it (another deck, or its own after a cut) takes along the parts of its
  embedded objects, of the charts only drawn as a picture, and the workbooks of its editable
  charts: only what these objects need, never the deck. On Copy the save worker reads them from the
  file with the engine's `copyElementData`, and they follow the copied slides to the other tabs
  under the same copy id. The pasted element keeps them in `extensions["com.gladoffice.pptx"]`, as
  bytes that no page reads, so they are there after Undo and in a saved `.glad`. A save or an
  export writes such an object with `pasteElements`, in the element's place and size, while its
  picture is unchanged, and gives an editable chart its workbook. An object with a drawing for old
  versions (VML) goes by its fallback markup. When the objects of one slide have over 20 MB, none
  of that slide's goes along. Without its parts (over that limit, pasted before they were read,
  copied from a tab closed meanwhile or in a browser without workers) an object is its picture and
  a chart gets a new workbook, and the notice counts both. So that the save knows such a picture,
  the import marks it (`object` in the same extension). Acceptance (`tests/carried.test.ts`): `a
slide pasted into another deck keeps its embedded workbook, its drawn chart and the workbook of its
editable chart`, `a pasted chart whose value was changed has it in the cells of its own workbook`,
  `a slide cut, saved and pasted back keeps its objects`, `an object pasted into a new design is in
its PowerPoint export`, `an object is written by its fallback markup, without the drawing of old
versions`, `an object pasted without its parts, or changed since, is a picture, and the save says
so`, `a slide whose objects have over 20 MB takes none along`; (`pptxSaver.test.ts`) `reads what the
charts of copied slides take along, in the worker only`.
- **Save** (`savePptxOnto(doc, base)`), on the parsed base package:
  1. Slides no page comes from are deleted; slides are moved into page order
     (`deleteSlide`, `moveSlide`). A slide the file lists without its part is no page and keeps
     its place in the list (`tests/save-new-slides.test.ts`, `deleting a slide takes that slide
out of the file, and no other`); slides that cannot be put in order stop the save. What pointed at a deleted slide goes with it, since
     PowerPoint repairs a file with a relationship to a part it has not got: click and hover
     links on slides, notes, layouts, masters and in SmartArt (their text, shape or picture
     stays), its places in custom shows, sections and the outline view, and a slide zoom, which becomes its picture
     (`deleting a slide others link to leaves no link to it, and keeps the text that was
linked`; engine: `removes what pointed at the slide elsewhere, and keeps its text, shapes and
pictures`, `removes the links to the slide from SmartArt and its place in the outline view`).
     So a link counts as part of the snapshot only when the snapshot has its page: a slide
     deleted, saved and brought back by Undo has its links written again (`a slide deleted,
saved and brought back has the links to it again`). A page that is a copy of a slide of the original (Duplicate, or Paste in the
     same deck) starts as a copy of that slide. The editor asks `duplicateSlide` to leave
     notes and classic comments to the page saver. The engine copies threaded comments with the slide.
     Each copy advances its author's lastIdx and gives modern comments and their nested
     replies fresh GUIDs (`copied comments advance each author's index`,
     `copied threads keep replies under fresh comment ids`).
     Editable parts, including embedded files, belong to each copy. Acceptance
     (`pptx-engine/tests/glad/slide-copy.test.ts`) includes `deleting a copied comment leaves the original`,
     `a duplicate keeps its notes and links them to the copy and the same master` and
     `a duplicate follows its original in the section`. Slide numbers start at the presentation's
     `firstSlideNum` (`slide numbers start at firstSlideNum`, `pptx-ops/tests/glad/ops.test.ts`).
     The slide retains its layout, and the page's changes are saved onto it as onto any slide: what the page
     does not hold stays (SmartArt, click triggers, hover links, End Show actions, a chart's
     workbook). The editor records what each page and element was copied from, beside the
     document and until the editor closes (`copiedIds`, `packages/artboard/src/utils/resize.ts`;
     the saver hands it over with each save), so a copy starts from its slide however much of it
     was changed since, after Undo and Redo, when it is the copy of a copy, and when the slide it
     came from is deleted before the save; a page recorded as another deck's is never taken for a
     copy of a slide here (`a duplicated slide changed almost wholly keeps its SmartArt, workbook
and hover link`, `a copy of a copy keeps its SmartArt when both slides it came from are deleted`,
     `a slide pasted from another deck is not taken for a slide of this one`; `pptxSaver.test.ts`:
     `a slide duplicated in the editor keeps its SmartArt, after Undo and Redo too`). A page
     without a record (duplicated before a reload), and a copy of such a page (`a copy of a copy
made before a reload keeps its SmartArt`), does not say what it was copied from: its
     elements are paired with
     those of each slide on its layout by type and name, and it is a copy of the slide with
     the most pairs that differ at most in their frame, when these are at least half of the
     slide's own elements (`copiedFrom`); one changed more is written as a new page, and
     loses those parts, as a renamed element of a copy loses its own (`a duplicated slide keeps
them when an element was added, one removed and others moved before the save`, `a duplicated slide has a creation id of its own`, `a duplicated slide keeps its SmartArt, triggers, hover links, show
actions and workbooks`, `a duplicated slide keeps its comments apart from those of its
original`, `a duplicated slide keeps an independent PowerPoint 365 thread`, `a new
slide with the elements of another by type and name, their content changed, is written afresh`). Another page without a source (new, or pasted from another deck)
     becomes a new slide after the previous one, on the layout `Page.layout` names when
     the package has that layout (`insertSlideWithLayout`; the layout's empty
     placeholders are not kept, the page's own are written, as that layout's: below). A
     page on no layout, or on one the package lacks, goes on the layout the slide before
     it is saved on:
     Paste gives such a page the master graphics of that slide, which then stay the
     master's, and Keep Source Formatting's are written as the slide's own on any layout
     (below). Its elements are written as in Export, except master graphics (`master`)
     that are the ones that layout draws: the new slide shows the master's, so they map
     to `decoration` as on import. They are its layout's when they equal (apart from ids,
     and the number or date a slide-number or date box shows) the decorations of a slide
     of the original on the same layout that does not hide them (and that this save does
     not move to another layout); with no such slide, the shapes of the master and layout
     pages as the deck was opened (`masterGraphicsFor`, what New Slide gives a page), or,
     without those, none when the layout draws none. Other master graphics (a slide
     pasted from another deck with Keep Source Formatting, or a duplicate whose
     background graphics were hidden) are
     written as the slide's own shapes, and the slide gets `showMasterSp="0"` so the
     layout's do not show as well. A deck saved with no slides has no slide to insert
     after, so it gets a blank slide on its first layout (`seedSlide`) that the save then
     removes: the masters, layouts and a `.pptm`'s VBA project keep their bytes. Only a
     package with no layout exports afresh (`exportPptx`, which also returns a source
     map). Unedited, such a deck saves as it was: the blank page the editor shows for it
     is not a slide of the file (`an unedited deck with no slides saves unchanged`).
     Acceptance: `a new slide is saved on its layout,
not on the layout of the slide before it`, `a slide duplicated after a slide on another
layout leaves that layout its own graphics`, `a duplicated slide leaves master
graphics to the master, save after save`, `a slide pasted with Keep Source Formatting
keeps its own master graphics, save after save`, `a duplicated slide with hidden
background graphics keeps them hidden`, `New Slide leaves the master and layout graphics
to them, on a layout in use or not`, `a deck with no slides saves with the slides added to
it`, `a macro-enabled deck with no slides keeps its VBA project when slides are added`.
  2. An unchanged page leaves its slide untouched.
  3. On a changed page, unchanged elements stay; changed and deleted ones are removed
     (`deleteElement`); changed and new ones are written as in Export and moved back to
     their stacking position (`reorderElement`). New shapes take the next free
     `p:cNvPr id` of the slide, group children included (`nextCNvPrId`; `an added
table gets a shape id no shape on the slide has, group children included`). Background, notes, transition and
     hidden are written only when they differ from the snapshot. What changed of an element is
     written into the XML its shape has (A changed shape keeps its own XML, below), and only
     what has no sure place there is written again. So a chart moved, resized or turned keeps its
     embedded workbook, style and colour parts, and an OLE object or an SVG picture stays
     what it is (`a moved or resized chart keeps its chart, only its frame
changes`, `a moved, resized or animated Office chart keeps its workbook and its chart part`,
     `a moved object without a picture stays on its slide`). A chart whose values
     or names changed gets them in its own part (Chart workbooks, below); one changed in more
     is written again. A shape that holds a PowerPoint equation (its
     XML has an `m:oMath`: PowerPoint wraps the box in an `mc:AlternateContent` with the
     equation in the Choice and a picture of it in the Fallback) is patched the same way
     when only its frame or animations changed: the frame moves in both branches, the
     equation keeps its bytes (`a moved, resized or turned equation box stays an equation,
its frame changed in both branches`), and so are its name and its link (`a renamed, linked
and unlinked equation box stays an equation, in both branches`). Any other change (fill, opacity, outline) writes the
     box again as its picture, and the save's notice counts it among those saved as pictures
     (`an equation box changed in more is written as its picture, and the save says
so`), as it does a copy of the box, on its slide or another (`a copied equation box is a
picture in PowerPoint, and the save says so`; `an equation box with the id of another shape
is still the one moved, hidden or copied`). A SmartArt diagram changed in one of its
     shapes is written again from its outline ([smartart.md](smartart.md), PowerPoint files), and so
     is a copy of it, on its slide or another (`SmartArt cut and pasted on another slide is SmartArt
there`). One that cannot be written so, or that is grouped with something else, is its shapes, which
     the notice says (`SmartArt child bullets are markers, saved as PowerPoint bullets`, `SmartArt
grouped with another shape is its shapes, and the save says so`); one whose outline we do not
     read counts as not exported, its copies too (`lostInCopies` finds a copy by what it draws). A group only moved
     or turned (its children unchanged) is patched the same way: its `grpSpPr` frame moves,
     `chOff`/`chExt` and every child stay byte for byte (`a moved or turned group keeps its
children, only its frame changes`). Any other change to a group keeps the group and
     every child the user did not change (an SVG picture with its PNG fallback, a chart
     or OLE `p:graphicFrame` with its relationships): the group's frame moves by the
     change; a child that a resized group scales along with it keeps its XML byte for
     byte, because the group's `a:ext` against its unchanged `chOff`/`chExt` scales it, but a picture
     whose box gets another shape is cut anew (A resized picture, below) and a child turned a quarter,
     also in a nested group, gets the frame it is drawn with; children in a new order change places;
     a child moved, resized or turned on its own gets only its `xfrm` moved, in the
     group's child space. A changed child keeps its own XML too (below); one written again,
     as in Export, stays in its place in the group: written as if the group's box were the slide, their
     frames are mapped into child space (`chOff + offset × chExt / ext`). Resizing a
     group scales its text sizes too, so its text children are written again with the
     new sizes (PowerPoint does not scale text with a group). The replaced child's
     relationships go when nothing else uses them. Children are matched by id: a removed
     child's shapes go from the group (with what only they used and their timing); an
     added child is written like a changed one and goes in right after the child before
     it. A changed nested group whose link is unchanged is saved the
     same way, inside its group, whose frame for it moves first: it keeps its XML and its unchanged children, and only its
     changed children are written again, in its own child space, and its children keep
     their animations (`a changed child of a nested group keeps the nested group and its
other children`, `a child of a nested group keeps its animation when a sibling is changed`). A flipped group keeps its flip: the import mirrors its children, so the save
     mirrors them back before it compares or writes them (a child moved right is moved
     left in a group flipped horizontally). The group's own properties are written on
     the group: its name on its `p:cNvPr`, its link as the `a:hlinkClick` there, its
     animations onto the group's shape id (the slide's timing is rebuilt, with the
     animations of its kept children on theirs). PowerPoint has no group opacity: as in
     Export it is multiplied into the shapes, texts, lines and pictures in the group; a chart, table or
     embedded object keeps its XML and does not fade. A
     changed video or sound in the group is written again like any other child and
     keeps its playback options (mute, volume and the rest of its timing node), as on
     the slide. A group's lock, roles, auto layout and depth are not in a `.pptx`, so they change
     nothing there (`auto layout and a depth on a group, which no .pptx has, keep its objects`); a child is hidden in place (Hidden objects). Whenever a
     kept group's child that has animations is written again, the slide's timing is
     rebuilt so its animations follow it. A group flattened by an earlier save has its own
     effects on each of its shapes, as in Export, whenever the timing is written again (`a group
written in one save keeps its own animation on every shape in the next`). A group written
     again as a whole, as in Export (Groups), is one with no `chOff`/`chExt`, an empty one, one whose
     diagram changed, or one with a nested group that holds a video or sound and cannot be saved in place itself (`a video in a
nested group stays where it is through a change of it or beside it`). Acceptance: `a scaled group keeps its SVG
picture, chart and OLE object, only its frame changes`, `changing one child of a group
keeps the others, only that child changes`, `a child moved in its group keeps
its object, only its frame changes`, `a group changed again after a save keeps its
objects`, `a flipped group keeps its objects, a child moved in it moves in mirrored child
space`, `a changed child of a flipped group is written mirrored back`, `renaming a group
writes only its name`, `a link on a group is written on the group, and removed again`,
     `an animation on a group targets the group, its children keep theirs`, `changing a
group's opacity keeps its SVG picture, chart and OLE object`, `removing a child from a
group removes only it and what only it used`, `adding a child to a group writes only that
child, in the group's child space`, `a changed video in a group keeps the other children
and its playback options`, `a changed child of a group keeps its animation`, `locking a
group, or hiding a child in it, keeps its objects`. A changed element's
     original is removed only once its new version is written: an object shown without
     a picture (`src` empty) that did not come from an exported empty frame (Empty
     picture frames), or one whose picture does not load, keeps its original
     (`a changed object without a picture stays, and the save says its change is lost`,
     `a changed picture that cannot be loaded stays on its slide`). In a kept group this
     applies child by child: an unchanged child without a preview simply stays, and a
     changed child whose picture is missing or does not load keeps its original XML
     (its partly written replacement is removed). A group written again as a whole
     keeps the whole source group instead. Acceptance: `a changed group keeps
unsupported pictures and their media`, `a moved group keeps all children when one
picture cannot load`. Every object kept this way is in the save's
     notice, and a user save (not a background recovery capture) shows the count, as an
     export does (`saving onto a PowerPoint file says how many objects it could not hold`).
     A new stacking order moves unchanged elements too (bring to front, send to back),
     so the order survives the save; with the order unchanged they keep their place
     among shapes the import skipped. Acceptance: `bringing an unchanged object to the
front survives the save`, `sending an unchanged object to the back survives the save`,
     `a new stacking order and a changed object both survive the save`.
  4. Decorations are never written while unchanged (the master draws them). If one is
     changed or deleted, the slide gets `showMasterSp="0"` (replacing any value it had,
     such as an explicit `"1"`) and its remaining decorations are written as ordinary
     shapes. A slide with `showMasterSp="0"` shows none of the master's or layout's footer,
     date and slide-number placeholders either (PowerPoint draws only a slide's own), so a
     hidden or deleted one stays away and a written copy is not doubled. Acceptance: `a new
slide with hidden background graphics shows no footer, date or slide number`, `a
duplicated slide whose layout has no original slide left leaves master graphics to the
master`. Acceptance: `a deleted master graphic stays deleted on a slide that says
showMasterSp="1"`. A page whose layout changed (Change Layout) moves its slide to that
     layout when the package has it: the slide's layout relationship points at it (the
     layout's empty placeholders are not added; the page has its own), the slide's
     placeholders that would take their look or place from the new layout (text
     placeholders, and pictures without a frame of their own) are written again as the
     page has them (text placeholders as the new layout's, below), while a table or chart
     in a placeholder keeps its own frame and stays; its decorations stay the master's only when they are the new layout's, as
     for a new slide (step 1); otherwise they are written as above. Acceptance: `a slide
whose layout changed is saved on the new layout, its placeholders where the page has
them`, `a slide whose layout changed keeps its table placeholder, and its picture
placeholder where it was`. A text box with a placeholder role (`TextElement.placeholder`)
     written on a slide that is on the page's layout (a new slide, one whose layout
     changed, a placeholder edited or typed into) is written as that layout's
     placeholder of that role (the import's `placeholderRoles` read backwards): `<p:ph>`
     with that placeholder's `type` and `idx`, the page's place as its own `a:xfrm`, and
     what the layout's text styles would add written out (no list marker, indent or
     spacing; anchored at the top), so it looks as on the page and PowerPoint, Reset
     Slide and a reopen still see the placeholder. An empty one is written with no text,
     so PowerPoint shows its prompt. A role the layout has not got is written as a text
     box. A rewritten box stores its formats as its own in the .pptx. After reopening,
     Change Layout leaves those values in place. Acceptance: `Change Layout writes the placeholders as the new layout's, an empty
one included`, `a new slide is saved on its layout, not on the layout of the slide
before it`, `an edited placeholder, an empty one typed into included, is saved as its
layout's placeholder`.
     Background graphics that changed because the master or layout did are the next step's.
  5. A changed slide size is written to `p:sldSz` whether or not any page changed.
     Only the size: the document already holds the geometry the user chose (content
     scaled or not), so slides and masters are not rescaled again. Acceptance: `a new
slide size is saved, whether or not the content was scaled`. A motion path in a file is in fractions of
     the slide, so the timing of a slide with one is written again (`a motion path keeps its length on the
page when the deck is resized`).
  6. If the slide's animations changed, or an element that has some was written again (on a
     slide with a camera: any element), the slide's timing is rewritten from the model
     (`setSlideAnimations`), so no animation points at a shape that is gone; otherwise it is
     left as it was, with the presets, build levels and repeats the model has not, but for the
     effects of deleted shapes (`a box added, taken off or written again without effects leaves
the slide's timing byte for byte`, `packages/pptx-artboard/tests/motion.test.ts`).
  7. Connector glue (`a:stCxn`/`a:endCxn`) names shape ids, and every element written
     again has new ones, so once a changed page's elements are written the glue is set
     against the slide's final shape ids, whichever of the connector and its shapes
     changed. An end the document glues goes to its element's shape. An end glued only
     in the file (the import leaves out glue whose site is not ours) follows its
     shape's original id to the new one, or comes unglued when that
     shape went (a new shape may take a removed one's id). Glue that does not change
     leaves the connector's XML as it was. Acceptance: `saving onto the original keeps
the glue when only the connector changed`, `… when only a shape it is glued to
changed`, `… when the connector and both shapes changed`, `… a glue the import left out
follows a replaced shape, and goes with a removed one`, `… inside a group, when a shape
it is glued to changed`, `… when the shapes and the connector were grouped in the editor`,
     `… when only one end shape was grouped with the connector`. An end glued to an element
     written as several shapes (a group, even one with a single visible shape) is not glued
     to one of them (`a connector glued to a group is not glued to one of its shapes`, `a
connector glued to a group with a hidden shape is glued to the group, not to the other`). A connector
     written again inside a group kept in place keeps its glue to the group's other
     children and to shapes outside the group, read from its XML in any attribute order and
     quote style, and an end the document glues anew goes to that shape (`recolouring a
connector inside a group keeps its glue`, `recolouring a grouped connector keeps its end
on a shape outside the group`, `recolouring a grouped connector reads its glue in any
attribute order and quotes`, `a grouped connector glued again to another top-level shape
takes the new shape`). Glue in a group is set once the page's elements are written too, so
     an end the document glues to a shape written after the group goes to that shape (`a grouped
connector glued again to a shape added in the same save takes the new shape`). A group
     written again, flattened or not, has each child's shape id recorded by the save, as a
     kept group's are, so a later save in the same session rebinds a
     connector in it (`a connector grouped in one save follows a shape outside the group
written again in the next`).
  8. A slide part that would be written as malformed XML stops the save with an error
     naming the part; no damaged package is written. Slides written into the package
     before the save (parsed again, pasted or duplicated) are checked too, and so is an
     ampersand that starts no reference (outside comments and CDATA). Acceptance:
     `a slide that would be written as malformed XML stops the save`, `a slide rewritten
before the save as malformed XML stops the save`, `a slide pasted as malformed XML stops
the save`, `a slide with a bare ampersand stops the save, a reference does not`, `a slide that
lost an end tag is refused; the order of its parts is not looked for`.
  9. A part nobody edited is written from its original bytes, also one with another program's
     namespace prefixes, GenOffice's SmartArt names, or a content type for a part that is not
     there. The engine repairs those when it reads a part's text, so the repair reaches the
     file with an edit of that part only. Acceptance: `a part another program wrote its own
way keeps its bytes until it is edited`.
     A changed slide, layout, master or presentation part that uses the prefix `r` without
     declaring it on its root gets the declaration, or the file does not open. Slide entries
     written with an end tag count like the short ones. A master that comes with a pasted slide, as it does unless the deck has the same with the
     same pictures and outside addresses, gets
     numbers of its own for itself and its layouts, a slide added with a layout joins the section
     of the slide before it, and a duplicate without its text has none in its groups. Acceptance:
     `pptx-engine/tests/glad/new-parts.test.ts`.
  10. A changed slide has `p:clrMapOvr`, `p:transition` and `p:timing` where the schema has
      them, whatever wrote them (`slideInOrder` in `packages/pptx-engine/src/glad/slide-order.ts`,
      run on every changed slide). Acceptance, on every deck of `fixtures/slides` and
      `CORPUS_DIRS`: `a save writes back what nobody edited, and a written slide is in order`.
- **One base** (`src/deck-saver.ts`). While a deck is open, every save of it (Save, Save As, a
  recovery copy, Export › PowerPoint, a translated copy) is written onto the file as it was opened
  and compared with the deck as it was loaded, never onto an earlier save. So whatever Undo brings
  back, a slide, an object, a master's shape, a theme colour, is equal to the deck as loaded and has
  its own XML and parts, also what Slides does not hold (`%s, saved and undone, is in the file as
it was opened`, `%s, saved, undone and redone, is as in a first save`, `tests/save-undo.test.ts`). The
  price is that each save writes all changes since the deck was opened. An added picture that had to
  be drawn, as PNG or upright, is kept for the next saves, as long as the deck is open (`the saves of a
deck draw a WebP picture once, and again only after it could not be drawn`,
  `artboard/src/export/pptx-picture.test.ts`). A save of the document last saved, as after a recovery
  copy, returns that file again (`the same document again is the file of the last save, and asks for no picture`). Such a
  save finds every loss since the opening, and names each only once, by kind and element, since
  slides move (`a loss is named once, also after its slide moved`); the page keeps those of a
  recovery copy for the next save the user sees. Groups in
  groups that were taken apart between two saves are taken apart in the file too, so their objects
  keep their XML (`groups in a group taken apart in one save leave their shapes as the file has them`).
  A program that changed the file on disk meanwhile changes nothing here: Save asks before it
  replaces that file, and a file opened again is a new base.
- **Off the main thread.** The save runs in a Web Worker (`gladoffice-pptx-save`) that
  keeps the base, so a large deck does not freeze the editor. It starts
  with the first save, so a deck only read never loads it. Pictures are drawn by the
  page on request (SVG and WebP become PNG; a worker has no `Image`). Where workers are
  missing, or the worker fails, saves run on the page from the base the page also
  keeps. Where the page's own code does not load either, as with the connection gone, that
  save is refused and the next one starts a new worker: a browser asks the network again for
  a worker, never for an `import()` that failed once, nor for a file such an import shares. So
  the steps after it, the Office repair and the document properties, run in the `.glad` worker,
  whose modules are its own. Acceptance: `saves in the worker and
falls back to the page when it fails`, `a save whose worker failed while the page's own copy
cannot load is refused, and the next save works` (unit), `a save that lost the connection
before its code came says so, keeps the work, and saves it once back`
  (`e2e/web/bad-networks.spec.ts`), and every Slides save E2E runs through the worker. The page sends a plain copy of
  the document made in one step (`plainCopy`): the same data as a JSON copy, but never the
  JSON text, which took over a second for a deck with tens of MB of pictures. Acceptance:
  `a Slides open and save copy the deck without writing it as JSON` (`mount.test.ts`), `a
plain copy holds what a JSON copy holds, in the same order, without making the text`
  (`packages/artboard/src/utils/plain-copy.test.ts`).
- A deck without a source (blank, template, `.glad`) exports from a blank package as
  before.
- The corpus sweep (`CORPUS_DIRS`) also checks: import, then save onto the original
  with no edit, keeps every slide, layout, master and theme part byte-identical.
  A second case moves every element by 1 px, saves onto the original and runs the
  OOXML schema check: the saved deck has no problem the original did not have
  (`pptx corpus stays schema-valid after every element moves by 1 px`; needs
  `xmllint`).

### A changed shape keeps its own XML

Slides holds less of a shape than PowerPoint does: no theme colour, shape style, alternative
text, proofing language, lock, or animation effect it cannot show. A shape written again loses
them, so it is not (`save-in-place.ts`, `carry.ts`, `carry-text.ts`; tests in
`save-in-place.test.ts`).

**The rule.** The element as opened and as it is now are both written by the export's own
writers. What differs between the two, attribute by attribute and child by child, is written into
the XML the shape has; what does not differ stays as the file has it. One function does this
(`carry`), for shapes, lines, connectors, text, table cells, a group's children and the notes. The
place of a child is its rank in the schema's order (`order.json`), so a gradient takes the place
of the theme colour; one table (`NONE`) says what is written where a property goes that the
shape's placeholder, list level or style would give back. What has no sure place is written
again as in Export: another number of rows, columns or merged cells, a drawn line or fill, a shape
and its text pulled apart, SmartArt, an equation's picture, a changed shape in a compatibility block
that is no equation (its fallback is what shows; `a shape in a compatibility block shows what was
typed when it is opened again`). A shape of ours that PowerPoint does not
have (a pill) gets its outline anew at another size. A picture (`p:pic`) is moved in place,
and gets its opacity there. **A resized picture** is cut anew: PowerPoint stretches the part that shows and
the outline with the box, where the editor fills the box, so `a:srcRect` and the geometry are written
where the new size changes them (`a loose picture made wider, higher or fainter after a save is written
where it is`). Any other change of a picture, such as its flip or corners, writes it again. The two written versions are only
compared: a picture or link they put on the slide goes unless the shape names it (`a shape filled with a
picture, given %s, leaves none that is not shown`).

- **Frame.** `a:xfrm` moves by the element's change, so what the file rounds otherwise stays. A
  line's goes from end to end, a connector's says its flips too; a line that is the diagonal of a
  turned box keeps its slope (`a turned line made longer keeps its direction`). An upright or level
  line does not show that the file flips it across itself: the flip it had is taken from the way it runs (`%s line with%s,
turned or longer, opens where it was left`). In a group stretched unevenly the change is worked out on the
  slide and taken back to the group's space; a child nearer a quarter turn than upright (45 up to 135 degrees) has
  its own width along the group's height there, as when it is opened and ungrouped (`liesOnItsSide`) (`a line or shape with "%s" in a group stretched unevenly
opens where it was left`). A text box that fits its text and
  was only moved keeps its height. Acceptance: `moving %s changes only its place`, `a wider text
box, and a taller shape, get only a new size`, `a connector follows the shape moved, and keeps its
style and glue`.
- **Look.** Acceptance: `a new fill of %s changes only its fill`, `a new outline width keeps the
outline's theme colour`, `a new opacity changes only the fill and outline alpha`, `a new name or link of %s
leaves the rest`, `a shape moved, typed into and filled before one save keeps the rest`.
- **Text.** The two texts are compared letter by letter, by words first, and each letter of the new
  one has a letter of the file: itself, or for a typed one the letter it takes its formatting
  from. That is a letter it replaced, else the one before it, else, at the start of a paragraph,
  the one after it; among these the first that looks as the typed letter does in Slides. So at the
  border of two runs typing goes on in the run before, unless it looks like the one after. Text in a
  paragraph that was emptied takes what it replaced; text in one that was empty in the file takes
  its `a:endParaRPr`. A paragraph split in two gives both its properties, and one added goes on
  like the end of the one before it, as after Enter in PowerPoint. Letters next to each other with
  one run and one look are one run; a run whose letters did not change is not touched, and in a
  changed one only what looks otherwise is written. An equation, a field and a line break stay or go
  as a whole, and what is typed beside a field is a run of its own; typing into an equation writes
  the box again. A line break the model shows as a new
  line stays a break while a line of its paragraph follows it and the lines on both sides are as they were or alike (`a word typed before
a line break leaves it, in a paragraph with space before it`, `lines joined at a break, and a break or a
line after one made a paragraph, leave the next paragraph`).

  Acceptance: `a word typed into a shape with text goes into
its run`, `a word typed into a text with a line break and a field leaves both`, `typing before and after two
fields leaves both`, `a word made bold
keeps its other formatting, and the other words theirs`, `text typed at the border of two runs
goes on in the one before`, `a paragraph emptied and refilled keeps the formatting it had`, `Enter in a
paragraph makes two of its own properties and runs`, `a paragraph added or removed leaves the
others`, `typing at two places of a paragraph, or into an empty one, takes the looks there`; from
  the real-file round trip, `typing into a text box keeps its picture-filled letters, its
animation and every other shape byte for byte`, `typing into a text box keeps a title
placeholder and its runs when the import joined them`, `typing into a text box types into the
run typed into when the next run starts with the same letters`, `gives a letter that went from one
run to the next the look it has there`; `a box with words and an equation
is text, and typing into it keeps the equation`.

- **Read back.** Before a kept shape goes into the file, the engine reads four shapes: this one, the
  one opened, and the export's two (`read-back.ts`). A property the user changed must read as in the
  new export, and any other as it was opened; what the file says of an outline or fill that was
  "none", such as its corners, may show up with the new one. The text must read as the text asked
  for, with the run properties it was opened with on every letter that did not change. Else the shape is written again
  as a whole, never half (`a shape that misses the edit, or lost something else, does not read back`).
  The layout, master and theme it is read with are parsed once for the whole save (`a save after every
shape changed parses the master and the theme once`).
- **Table.** Cells, column widths and row heights take their changes one by one (`a word typed into
a table cell changes only that cell`, `a wider column and a filled cell leave the other cells`).
- **Group.** A child is written the same way (`a shape in a group typed into, filled and moved
keeps the rest`).
- Its shape id stays, so its animations, those of the other shapes and the glue of connectors do
  too, and an edit that is undone writes the bytes that were opened (`an edit that is undone saves
the slide as it was opened`). A paragraph added to a list that builds by paragraph has no effect, also
  one brought back after a save without it; the notice counts it among the effects left out (`a paragraph added to a list that builds by
paragraph leaves the timing as it was, and the save says it is not in the build`, `a paragraph brought back
after a save without it has no effect, and the save says so`, `a list that lost its only effect with a
paragraph says so when the paragraph is back`, `a paragraph added to a list a kept click sequence builds
is named also when the rest is written again`).
  An effect follows its paragraph, known by its words, else by its place among the others (`paragraphs in
another order or typed again keep their effects`). When paragraphs went and others were typed anew, only the place
  tells which is which, and the notice counts it when one of them has an effect (`a save says so when it cannot tell which paragraph an effect belongs to`); one whose paragraph is gone goes, whole, in kept click
  sequences too (`a paragraph removed from a list that builds by paragraph takes its own effect, the others go on with theirs`, `an effect goes with its paragraph as a whole: what it does to the
whole shape after, its sound, and in a click sequence`), and what holds nothing without them goes too
  (`the main sequence goes with its only effect when a sound keeps the timing`, `a click sequence that loses
its only effect leaves the effects of other shapes as they were`, `a build entry goes with
the last effect of its group`). The slide is parsed again after the edits, so a kept embedded font
  subset covers what was typed.

## Export (artboard → pptx)

### API path

The probe used exactly this sequence. Save, re-open and `tools/ooxml-validate` were all
clean.

1. Create the deck:
   - `bytes = await createBlankPptx()` (E/blank.ts:138): one blank 16:9 slide, an empty
     layout and master, and theme fonts Calibri and Microsoft YaHei;
   - `opened = await openPptx(bytes)` (E/index.ts);
   - `setSlideSize(opened, doc.width * 6350, doc.height * 6350)` (E/index.ts). The
     blank deck is fixed at 16:9 (E/blank.ts:37), so do this before adding content.
2. Add the other slides: `insertBlankSlide(opened, i - 1)` for each page `i ≥ 1`
   (E/index.ts). It inserts after the given index and reuses that slide's layout.
3. Per slide `i` (always re-read `slide = opened.deck.slides[i]`; see the pitfalls):
   - **Background:**
     - a colour: `setSlideBackground(opened, slide, '#RRGGBB(AA)')` (E/index.ts);
     - a gradient: `setSlideBackground(opened, slide, { stops: [{pos, color}], angle, radial })`;
       `GradientFillPatch` is at E/generate.ts:1051;
     - a background picture (`Page.backgroundImage`):
       `setSlideBackgroundImage(opened, slide, { bytes, ext }, tile)` (E/index.ts), then
       the `<p:bg>` gets the tile's `sx`/`sy` and an `alphaModFix` for transparency.
   - **Elements, in z-order** (mapping below). Each insert returns the live element.
     Straight after inserting, record `spid = elementSpid(el)` (E/animation.ts:128), because
     element ids do not survive a reparse.
   - **Per-element patches that do not reparse** (they set dirty flags that `savePptx`
     applies, E/index.ts):
     - rotation and flips: `el.transform.rot`, `flipH`, `flipV`, then
       `el.dirtyTransform = true`;
     - stroke and dash: `el.stroke = { fill:{type:'solid',color}, width, dash }`, then
       `el.dirtyStroke = true`;
     - crop: `editPictureSrcRect(slide, el.id, {l,t,r,b})` (E/index.ts);
     - autofit: `setElementTextBodyProps(slide, el.id, { autofit: 'none' })`
       (E/index.ts);
     - shadow: `setElementEffects(slide, el.id, { shadow })` (E/index.ts);
     - picture opacity: `setPictureOpacity(slide, el.id, opacity)` (E/index.ts);
     - shapes from a path: `setShapeCustomGeometry(slide, el.id, { w, h, cmds })`
       (E/index.ts, `CustGeomPath` at E/custgeom.ts:438).
   - **Groups:** call `groupElements(opened, i, childIds)` (E/index.ts) straight after
     inserting the group's children, so that the group, which is appended at the end,
     keeps its z-position. Then find the new group by `spid` and set its rotation through
     `dirtyTransform`; the `chOff`/`chExt` are kept (E/generate.ts:1645).
   - **Links:** `setElementLink(opened, i, elementId, { kind:'url', url } | { kind:'slide', slideIndex })`
     (E/hyperlink.ts:74). Resolve the element by `spid` first.
   - **Hidden:** `setSlideHidden(slide, true)` (E/index.ts).
   - **Transition:** `setSlideTransition(slide, 'fade' | 'push' | 'zoom')` (E/index.ts).
   - **Animations, last:** `setSlideAnimations(slide, SlideAnimation[])` (E/animation.ts:1102),
     with each item `{ spid, effect, trigger, durationMs, delayMs, direction? }`.
   - **Notes** (`notes.ts`): notes the slide has are typed into like a text box (A changed shape
     keeps its own XML), so bold words, links and line breaks stay (`a word typed into the notes
keeps their formatting, breaks and language`, `a line added to the notes leaves the others`); a
     soft break reads as a new line (`a soft break in the notes is a new line`). New ones:
     `setSlideNotes(opened, i, text)` (E/notes.ts:116), without the language it names, Chinese
     (`new notes name no language`). It creates the
     notesSlide and the notesMaster when missing.
4. Save: `await savePptx(opened)` (E/index.ts).

Image bytes come through `exportPptx(doc, { loadImage })`, where
`loadImage(src) → Promise<{ bytes, ext } | null>`. This mirrors the metafile callback on
import:

- the browser host decodes `data:` URLs and fetches nothing;
- `null` is a picture that cannot be exported (another scheme, data no decoder reads): it is
  left out and named in the notice. A rejection is a picture that could not be loaded now, as
  when the connection was lost before its code came: the save or export fails, so the picture
  never counts as saved, and the next one writes it. Acceptance: `a save whose picture could not
be loaded is refused, and the next one writes the picture`
  (`packages/artboard/src/pptx/pptxSaver.test.ts`), `a picture whose code cannot be loaded is a
failure; one that cannot be drawn is left out` and `an export whose picture could not be loaded
is refused, and the next one has the picture` (`packages/artboard/src/export/pptx-picture.test.ts`);
- Node tests resolve template images from `packages/templates/assets`.

The templates' images are `.webp`. `addPicture` accepts webp (E/insert.ts:495), but
PowerPoint before Microsoft 365 cannot show it. So the browser host re-encodes webp to
PNG, and Node tests keep webp.

Pictures whose `src` is an SVG data URL (ornament pieces, `generated` icons and QR codes,
equations) go out twice. The host's `loadImage` returns the PNG the browser draws at 2×,
which `addPicture` writes as `a:blip@r:embed`, the fallback for readers before
PowerPoint 2016. `addSvgBlip` (src/svg-blip.ts) decodes the SVG from the `src` itself
(base64 or percent-encoded) and writes it as `ppt/media/imageN.svg` (`Default
Extension="svg" ContentType="image/svg+xml"` in `[Content_Types].xml`, an image
relationship from the slide; identical bytes share one part), and the Office 2016
extension as the blip's last child, after any recolour effect:
`<a:blip r:embed="rIdPng">…<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rIdSvg"/></a:ext></a:extLst></a:blip>`.
PowerPoint 2016 and later draw the SVG. Without a PNG from the host the picture is left
out and named in the notice, as before; an SVG that does not decode goes out as the PNG
alone. Import reads such a picture back as its SVG (Pictures, above). Acceptance
(`packages/pptx-artboard/tests/svg-image.test.ts`): `also carries the SVG itself as
asvg:svgBlip`, `a generated icon carries its SVG as asvg:svgBlip`, `a recoloured SVG
picture keeps a:extLst last in its blip`, `export then import gives back the SVG, not
the PNG`, `a deck with SVG pictures validates`.

A shape's picture fill (`fillImage`) and a page's background picture whose `src` is an
SVG data URL do the same when stretched (`withSvgBlip`, the same part for the same SVG
anywhere in the deck; the relationship is from the slide, layout or master the fill is
on), after the fill's `alphaModFix`; the engine reads a fill's or background's svgBlip
first too. A tiled one (`a:tile`, such as a texture) stays the PNG alone: `a:tile`'s
`sx`/`sy` scale the picture's own pixel size, written for the PNG, and an SVG has no
pixel size of its own (PowerPoint documents nothing about which of the two it tiles),
and a tiled SVG would come back without its tile size. Acceptance (same file): `a
shape's stretched SVG picture fill also carries the SVG as asvg:svgBlip`, `a stretched
SVG page background also carries the SVG as asvg:svgBlip`, `a translucent SVG fill and
background keep alphaModFix before a:extLst`, `a tiled SVG fill or background stays the
PNG alone, and its tile size comes back`, `export then import gives back SVG fills and
backgrounds, not their PNGs`, `a deck with SVG fills and backgrounds validates, one part
for the same SVG`.

Pitfalls the probe hit:

- `materializeSlide` (E/index.ts) reparses the slide and **renews every element id**.
  So do `appendRawElements` (E/index.ts), `setElementLink` and `groupElements`.
  Always re-read `opened.deck.slides[i]` and find elements by `spid`; `matchesElementRef`
  (E/identity.ts:68) also accepts `e_<cNvPr id>`.
- `groupElements` accepts only text, shape and picture elements, and at least two of them
  (E/index.ts). A nested group needs `buildGrpSpXml(slide, bbox, childrenXml)`
  (E/insert.ts:677) plus `appendRawElements`, as `groupWritten` uses it.
- A `'textbox'` always gets `spAutoFit`: `NewElementBodyPr.autoFit` has no `'none'`
  (E/insert.ts:43, :84-89). For fixed-height boxes, clear it afterwards (step 3).
- Write every run explicitly: no `*Implicit` flags, and `fontFamily` set. The blank master
  has empty `txStyles` (E/blank.ts:83), so anything omitted falls back to 18 pt Calibri.
  `generateRunXml` writes `fontFamily` into the latin, ea and cs slots (E/generate.ts:905-913).
  The one exception is a placeholder on a layout the export wrote itself (below).

### Saving a Slide Master edit

What Slide Master view changed is saved in the master and layout parts, and the slides are left
to them (`src/save-masters.ts`), so the file and the deck agree on what is the master's, and the
next edit, after a reopen or an undo, starts from the same state.

- **Shapes.** A changed master or layout shape is changed in its part's own XML where that can say
  it, else written anew in its place; new ones are added, deleted ones go, and the stacking order
  follows. Of placeholders and of date, footer and slide number boxes only the place, a deletion and
  hiding are written: their text and its look reach PowerPoint through the slides.
- **A deleted shape** is remembered in the source map as its XML was, so undoing the deletion after
  a save puts that XML back, with another number when a shape made since has its own. One that names
  other parts (a picture) is written from the page instead.
- **Slides.** When a layout draws other shapes than at the last save, a slide whose background
  graphics are those shapes keeps none of its own: it shows the layout's. A slide that hides them
  stays `showMasterSp="0"`, without copies. Where a shape cannot be written (a picture that does not
  load, or that was never shown), the part keeps the old one, at the page's place for it, and the save
  says so for the first slide that shows it. A date, footer or number box the master shows on a slide
  (`<p:hf>`) is no graphic of the slide: it follows its box in the master or layout. A slide
  that hides them has the page mark `hidesGraphics` (`showMasterSp="0"`), so it goes on hiding when its
  layout has lost its last graphic and gets another. Its hidden copies, where it has some, go before
  the mark: a file made before the mark has no other sign.
- **Backgrounds.** A layout's background is written only when it is its own (`ownBackground`), and
  leaves the part when it stops being so. A slide with no `<p:bg>` gets one only when its page's
  background is not the one it inherits.
- **Order.** The parts are made before the slides, which need to know what their layouts draw, and
  put in the package after them: a slide's placeholders are read with the places they had.

Acceptance (`packages/pptx-artboard/tests/master-saves.test.ts`): `a shape added to a layout and
deleted comes back into the file when that is undone after a save`, `a deleted placeholder and a
deleted logo come back as the file had them`, `a logo moved twice, with a save and a reopen between,
is on its slides once`, `a logo given another colour, and a shape added, are the master’s own in the
file`, `a slide that hides its background graphics keeps them hidden until it shows them`, `a slide
number the master shows stays on its slides`, `a slide put on another master’s layout shows that
one’s logo once`, `a layout and a slide without a background of their own follow their master’s, save
after save`, `a background a layout got, undone after a save, goes from its part`, `a picture background a
layout got and lost leaves no picture in the file`, `a picture that cannot be shown, or does not load,
leaves the master’s own where the page has it`, `a placeholder comes back when a shape has its number
by then`, `a new shape keeps its link, and a connector its shapes`, `a layout added to a deck whose
second master changed shows its own master’s logo`, `a logo moved away and back between saves stays the
master’s on its slides`, `a footer the master shows stays when its logo moves, and moves with its box`,
`a slide that hides its background graphics hides one its master gets after it had none`, `two slides on
one layout that show their graphics again in one save each show them once`, `a slide on no layout that
shows its graphics again shows none the file’s layout has`; and
`packages/artboard/src/utils/background.test.ts`.

### Slide master and layouts on export

A deck with masters, its own or derived from its design (`withMasters`, editors/design-editing.md,
Masters derived from the deck's design), is exported with them as real parts, so
PowerPoint's Slide Master view shows the deck's design and an edit there reaches the
slides. A deck with neither keeps the blank master (steps above). A deck with several masters
is exported with the first alone: a layout of another one draws that master's shapes and
background itself, so its slides look the same (writing several theme and master parts is not
worth its size; a save onto the original keeps them all). In
`src/masters-export.ts`:

1. **The parts.** A first pass writes the master page and each layout page onto slides of a
   blank deck, with the same writers as slides (background, background picture, shapes in
   z-order: everything but placeholders, hidden elements and date and slide-number boxes).
   Their `p:bg` and `p:spTree` become `ppt/slideMasters/slideMaster1.xml` and
   `ppt/slideLayouts/slideLayoutN.xml` (N in the order of the layout pages; the
   relationships of pictures and links come along, the slides themselves are deleted).
   A layout that hides the master's shapes has `showMasterSp="0"`; each layout is
   `<p:cSld name>` the layout page's name and `preserve="1"`; the master lists them in
   `p:sldLayoutIdLst`.
2. **Placeholders.** Each placeholder box of a master or layout page becomes a `p:sp`
   with `<p:ph>` (`title` type `title`; `subtitle` `subTitle` idx 1; `body`, `body2`,
   `heading`, `heading2` type `body`, idx 1 to 4), its box, insets and anchor in
   `a:bodyPr`, the prompt as its text, and its formatting in `a:lstStyle` `lvl1pPr`
   (alignment; `defRPr` size, bold, italic, colour, and the font only where it differs
   from the master's for that role). The master's own title and body formatting is its
   `p:txStyles` (`titleStyle` from its title placeholder, `bodyStyle` levels 1 to 9 from
   its body placeholder, no bullets, no indents), fonts as theme references
   (`+mj-lt`/`+mj-ea`/`+mj-cs` for the heading font, `+mn-*` for the body font) when they
   are the theme's.
3. **The theme.** `doc.theme`, else the derived one, is written into the theme part
   (`writeTheme`), with the heading and body fonts in the latin, ea and cs slots.
4. **The slides** go on their layout's part (`insertSlideWithLayout`; the empty
   placeholders it brings are removed; a page on no layout of the masters goes on the
   first and hides the master's shapes). A placeholder text box whose role its layout has
   is written as that placeholder (`<p:ph>` with the same type and idx), with every value
   explicit as before except the runs' font and colour where they equal the layout
   placeholder's: those are inherited, so changing the master's or theme's font in
   PowerPoint changes those slides. A slide's `master` copies that are exactly what its
   layout draws (master's shapes unless the layout hides them, then the layout's; ids,
   locks and marks aside) are left to the layout and master; otherwise the slide writes
   them itself and gets `showMasterSp="0"`. The slide's own background is written as
   before. What the slide shows is unchanged.

Acceptance (`packages/pptx-artboard/tests/template-masters.test.ts`, on the four template
decks of editors.md): `a template deck exports its master and layouts as slideMaster and
slideLayout parts`, `the layouts carry placeholders with the slides' formatting and every
slide is on its layout`, `slide placeholders inherit the master's font, and the theme
names the deck's fonts and colours`, `master shapes are drawn by the master, not
repeated on the slides`, `an exported template deck validates and imports back with the
same slides`.

### What each artboard element becomes

| Artboard      | Engine call                                                                                                                                                        | Notes |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| `TextElement` | `addElement(slide, { kind:'textbox', offset, paragraphs, bodyPr:{ insetsEmu: insets or 0, wrap: 'none' or 'square', anchor } })` (E/insert.ts:207, options at :46) |       |

Formatting a selection preserves both the letters and the extent of the change
(`only the selected words reopen with their text effects`).

Details for text elements:

- **Paragraphs:** one engine `Paragraph` per `textParagraphs(el)` paragraph
  (A/text/runs.ts:57):
  - `align`;
  - `lineHeight = el.lineHeight / 1.2 * 100`;
  - `bullet`: `{type:'char', char:'•'}` for `'bullet'`, or
    `{type:'number', numType:'arabicPeriod'}` for `'number'`;
  - each level indents by 1.4 em. A new list reserves another 1.4 em at the marker's
    size for its hanging indent (`a new list keeps the space for its bullets at each level`).
    A new numbered list counts across levels as on the canvas
    (`indenting an item keeps the numbers shown on the slide`).
- **Runs:** each run's resolved style comes from `resolveStyle(el, run)` (A/text/runs.ts:52)
  and becomes an engine `TextRun`:
  - `fontSize = px / 2`;
  - `bold = fontWeight >= 600`;
  - `italic`, `underline`, `strike`;
  - `color`;
  - `fontFamily`, or for a run with a `fontStretch` the hosted width sibling nearest to it
    when that is nearer than the family's own normal width (`widthFamily`,
    editors/design-editing.md, Font width and variable axes);
  - `letterSpacing = em * pt`.
  - a run's resolved `textTransform: 'uppercase'` → `capExplicit: 'all'`, the letters as
    typed (`all-caps text saves as PowerPoint caps, not as capital letters`).
- **Element styles:**
  - `backgroundColor` → run `highlight`, a run's own highlight over it
    (`tests/script.test.ts`: `a text box's Highlight is written on its runs, a run's own over it`);
  - `strokeColor`/`strokeWidth` → run `outline`;
  - `shadow` → `setElementEffects` on the box (PowerPoint draws a no-fill box's shadow on
    the glyphs);
  - `autoHeight: false` → autofit `'none'`; `autofit: 'shrink'` → `<a:normAutofit>` with
    its `fontScale` and `lnSpcReduction`.

| Artboard           | Engine call                                                                                                                                         | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ShapeElement`     | `addElement(slide, { kind: prst, offset, fillColor, stroke:{color, widthEmu}, adjustments })`                                                       | Rule: only stretch-invariant shapes map to presets: `rect`→`rect`, `circle`→`ellipse`, `triangle`, `right-triangle`→`rtTriangle`, `diamond`, `pill`→`roundRect` with `{adj: 50000}`, a plain `rounded-rect` (no `adjust`)→`roundRect` with `{adj: 12000}` (its corners are 12 % of the shorter side; docs/spec/editors.md, Rounded corners stay circular). Every other library shape, and (b) `path`, becomes `addElement({ kind:'rect' })` followed by `setShapeCustomGeometry` with the shape's path (`pathFor(w,h)` when it has one) converted to absolute M/L/C/Q/Z in EMU (`custGeomXml`, E/custgeom.ts:476). Arcs become cubics; that needs a small SVG path parser in the new package. A gradient `fill` uses `setElementFill(opened, slide, id, GradientFillPatch)` (E/index.ts). Flips and rotation go through `dirtyTransform`. `strokeStyle` → `dash` `'dash'` or `'sysDot'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `LineElement`      | `addElement(slide, { kind:'line' \| 'lineArrow' \| 'lineArrowDouble', offset:{ x: cx - L/2, y: cy, cx: L, cy: 0 }, stroke })` (E/insert.ts:117-123) | Then `rot = rotation * 60000`. Caps other than "both triangle" are a string edit of `<a:headEnd>`/`<a:tailEnd>` in the new fragment's `anchor.originalXml` before the slide reparses: `arrow`→`arrow`, `circle`→`oval`. `square` and `bar` are lossy.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `ImageElement`     | `addPicture(opened, slide, { bytes, ext, offset, name })` (E/insert.ts:591)                                                                         | `ext` must be png, jpg, gif, bmp, webp or tiff (E/insert.ts:489-498; no SVG). SVG, AVIF, `generated` icons and QR codes are rasterised to PNG at 2× (A/export/rasterize.ts). Crop: `l = -left / imgW`, `t = -top / imgH`, `r = 1 - (width - left) / imgW`, `b = 1 - (height - top) / imgH` from `cropGeometry` (A/utils/crop.ts:6), then `editPictureSrcRect`. Geometry (`pictureGeometryXml`): string-edit `prstGeom` in the fragment to `ellipse` for `radius: 'circle'`, to `roundRect` with `adj = min(50000, radius / min(w,h) * 100000)` for a radius, and for a `mask` to the geometry a shape with that id writes (its preset, else `a:custGeom`; mirrored `a:custGeom` on a flipped picture unless the preset is symmetric). `setShapePresetGeometry` and `setShapeCustomGeometry` refuse pictures (E/index.ts, 1151). Border → `stroke` + `dirtyStroke`. Non-neutral `filters` are baked into the exported bitmap with a canvas filter: before the export the browser draws each filtered picture with the canvas's own `filter` (the CSS filter the editor shows) into a PNG of at most 4,096 px a side, and the picture goes with neutral filters (`withBakedFilters`, A/export/filter-bake.ts; `a filtered picture goes with its filters drawn in, the document unchanged`). A browser without canvas filters, or a picture it cannot draw, keeps the picture unfiltered. A picture's `grain` is drawn over it the same way, at its size on the slide (`a picture with grain goes with its grain drawn in`); a page's grain is not written (PowerPoint has no texture over a slide). A `pixelated` picture (pixel art) goes first pre-scaled by a whole factor with nearest-neighbour pixels so PowerPoint shows it sharp (`withPixelScaled`, A/export/pixel-scale.ts; the factor rule: editors/design-styles.md, Pixel-art pictures); the flag itself is not written. |
| `GroupElement`     | children inserted with absolute coordinates, then `writeGroups`                                                                                     | Groups, above: a real group, or flattened (its `opacity` is multiplied into the children).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Page               | `setSlideBackground`, `setSlideTransition`, `setSlideHidden` (b), `setSlideNotes` (b)                                                               | `Page.height` (long pages) does not apply to decks; `Page.name` is dropped.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `ElementAnimation` | `SlideAnimation`                                                                                                                                    | Reverse of the import table; each effect's preset comes from the motion engine's registry (`effectOf(id).pptx`, docs/spec/motion/build-foundation.md, 9.6). `typewriter` → `wipe` and `count-up` → `fade` (lossy); a `wipe` with `params.from` keeps its side; `loop`, `hover` and `scroll` steps and effects without a preset (`scroll-parallax`) are left out and listed. A flattened group's effects come after each child's own (an exit leaves every child, one with an entrance of its own too): the group's one step is written for each child, the first with its delay and the others with it (delay 0); a group's wipe then clips each child on its own and is listed as approximate. A page camera (`drift`) is one motion path per depth layer, with the slide, three layers at most (motion/camera-and-web.md, 5.4). Pages are walked in `buildTimeline` order (A/animation/timeline.ts). `auto` steps: the first is `afterPrev`, later ones `withPrev`. In each click step, the first is `onClick` and later ones are `withPrev`. `delayMs` is the step's own delay, from the start of the step before, as the engine's `withPrev` reads it (the engine writes each start from the click); import reads it back the same way. A `byParagraph` effect writes one effect per non-empty paragraph (`paragraph` = its index; the engine adds `bldP build="p"`): the first where the effect stands, the others after its group, each `onClick` (click) or `afterPrev` (auto).                                                                                                                                                                                                                                                                                                                                                                                              |
| `ElementLink`      | `setElementLink`                                                                                                                                    | `{page}` → `{kind:'slide', slideIndex}`. Links on group children are written before they are grouped (the engine only links top-level elements).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### Lossy on export (kept only in `.glad`)

These cases go in a short export notice, not in the import report.

A slide's timeline goes as clicks, one for each pause point (editors/design-animation.md, Animated
presentations), named `Timeline` among what the file leaves out (`what plays over a pause point stops
there and goes on after the click`).

A shape's motion paths after its first: the file counts each from the shape's place on the slide, the
page from where the path before left it (`a second motion path starts where the first ends, counted from
the shape's place in the file`). Play on a clip that Pause stopped is written as another Pause and read
back as Play: PowerPoint's Pause lets a paused clip go on, its Play starts it again. Such a clip's node has no end at
the next click (`onNext`), which would end it there.

The notice lists what the file leaves out (an element of a kind PowerPoint has no place for,
a clip or a 3D model that could not be written, a picture that could not be read, a SmartArt
diagram saved as loose shapes) and, apart,
the animation effects it plays as another one or leaves out. Only the first count as left
out (`exportLosses` in `packages/pptx-artboard/src/export-paint.ts`, shared by the app's
toast, the save onto a .pptx and the CLI's warning): the second leave their element in the
file. The editor's toast (Export › PowerPoint, where it is the closing toast in place of
"Exported", and a save onto a .pptx, the save worker's included) says both in one:
`{count} elements could not be exported to PowerPoint` and `PowerPoint plays {count}
animation effects as others or leaves them out` (each effect counted once, as
`exportLosses` lists them; `export/pptx-notice.ts`),
`Saved to PowerPoint as pictures, no longer editable there: {count}` (an equation, an embedded
object: in the file, so not among the elements left out), and
`Changed charts keep only their values in Excel, without formulas or other sheets: {count}` (Chart workbooks). The CLI and MCP warning
`settings_left_out` names a locked element (`Lock`), a font weight other than 400 and 700 (`Weight`), a font width
(`Width`) or other axes (`Axes`) the file has no family for, and an embed,
now a linked box (`Embed`), each once (`a lock and a weight PowerPoint does not have are named, once, and not as
elements left out`). The app does not say these: nobody loses content by any but the last, a notice that most
design exports show teaches people to ignore it, and it has no word for an embed that fits a list. Export › PowerPoint outside the dialog (Save As)
has the same text as a notice, and the CLI the warning `chart_workbooks_replaced`. A recovery capture says nothing, and
what it wrote is said at the next save, whose own notice no longer has it (the capture
already wrote those slides). A save as .ppt or .odp says the same, once the converter has made
the file: `saving as .ppt or .odp says what PowerPoint cannot hold, once the file is made`,
`saving onto a PowerPoint file says when it plays animations as
others`, `mount.test.ts`. An element without a name of its own is written under PowerPoint's default name
(`Video 3`), never under its `.glad` id. Acceptance: `approximated animation effects are not
counted as elements left out` (`tests/export.test.ts`), `an unnamed clip is written under
PowerPoint's name, not its id` (`tests/media.test.ts`), `the PowerPoint warning names each
element left out and counts no animation` (`packages/cli/tests/design-exports.test.ts`).

- **Font weights** other than 400 and 700 become bold or not bold, named by the CLI and MCP only.
- **One family per run.** The engine writes it into the latin, ea and cs slots. Fonts are
  not embedded.
- **Run-level shadow** is not written by `generateRunXml` (E/generate.ts:878); only the box shadow is.
- **Element opacity** on shapes is multiplied into the solid or pattern fill's alpha. A
  picture's opacity is its blip's `<a:alphaModFix amt>` (`setPictureOpacity`), among the
  blip's effects and before the `a:extLst` that carries an SVG's `asvg:svgBlip` (the
  schema puts the extension list last); its border stays opaque, as PowerPoint fades
  only the image. A shape's picture or texture fill gets `alphaModFix` at opacity × (1 −
  the fill's `transparency`), so it comes back as that transparency, which draws the
  same. A group's opacity is multiplied into its children first. A text box's opacity goes into
  its letters' colour (`a:alpha`), as does a run's own translucent colour, and comes back as
  that colour (`a translucent text box fades its letters, and a run's own translucent colour
stays`). A shape's gradient stops and outline and a line's stroke include the element opacity
  (`opacity fades both the gradient and its outline`, `a translucent arrow stays translucent`). Acceptance (`tests/opacity.test.ts`): `a translucent
picture writes its opacity as alphaModFix in its blip`, `an opaque picture writes no
alphaModFix`, `a translucent recoloured SVG picture keeps its effects before
a:extLst`, `a translucent picture comes back with its opacity, an SVG one as its SVG`,
  `a group's opacity reaches the pictures in it`, `a shape's opacity reaches its picture
fill, with the fill's own transparency`, `a deck with translucent pictures and fills
validates`.
- **`textTransform`** `lowercase` and `capitalize` are lost.
- **Font width and axes:** `fontStretch` becomes a hosted condensed or expanded sibling
  family where one is nearer (Archivo Narrow, Barlow Condensed, …), else it is lost, as
  `fontVariation` always is. PowerPoint has no width or axis setting; the text keeps its
  family and weight. A width that ends more than 8 % of the normal width away, and axes, are
  named by the CLI and MCP only. Character spacing does not stand in for a width: set so that
  the line is as long, it runs narrow letters into each other and pulls wide ones apart
  (compared 2026-12-31 on Archivo, Open Sans and Instrument Sans).
- **Line caps** `square` and `bar` are lost.
- **Gradient angle** is written with `scaled="1"` (E/generate.ts:1097): an angle that is not
  a multiple of 90° on a non-square box draws differently. Shapes can pass `rawFillXml` to
  `setElementFill` to write `scaled="0"`; backgrounds cannot.
- **Transition duration:** Slides writes the exact milliseconds in `p14:dur` and a speed
  for older readers (`a fade keeps its duration and advance time`).
- **Animation effects** `typewriter` and `count-up` (played as wipe and fade), `loop`,
  `hover` and `scroll` steps and `scroll-parallax` (left out), the page camera when it has
  more than three depth layers or moves an element touching the slide's edge (`drift`).
- **Images:**
  - image filters are baked into pixels and are no longer editable;
  - generated icons and QR codes become plain pictures;
  - images with a cross-origin `http(s)` `src` are never fetched (no third-party
    requests); they export as an empty frame (Empty picture frames) and are listed in
    the notice.
- **Editable shape presets** become freeforms for library shapes outside the preset rule.
- **A group** that PowerPoint cannot hold (Groups): its children are loose shapes.
- **`locked`**, named by the CLI and MCP only.
- **Empty-paragraph height:** `generateParagraphXml` writes no `endParaRPr`
  (E/generate.ts:795-856), so empty lines take the 18 pt default.

## Not yet editable

`compatReasons(opened): CompatReason[]` is a pure function of the parsed `SlideDeck`. It
walks `slide.elements` and group children recursively, and `slide.decorations`. Each
reason is something the editor cannot edit yet: the deck still opens in Slides, the
element shows as its stored picture or a placeholder, saving keeps it byte for byte
while it is left alone, and the import strip lists it (editors.md, Opening PowerPoint
files). Until 2026-10-11 a reason sent the deck to GenOffice Slides (compatibility
mode), which is deleted. Every rule is a predicate, so it can be tested.

| Code             | Predicate                                                                                                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chart`          | `el.type === 'chart' && !chartRepresentable(el.chart)` (combo, secondary axis, 3-D, pie-of-pie, stock, bubble, multi-level categories, stacked lines and areas), or `el.type === 'passthrough' && el.kind === 'chart'` |
| `smartart`       | passthrough with `kind === 'smartart'` and no `previewShapes`                                                                                                                                                          |
| `ole`            | passthrough with `kind === 'ole'` and no `previewPicture`                                                                                                                                                              |
| `unknown-object` | passthrough with `kind` in `unknown`, `media` or `connector`, and `!el.noChip`                                                                                                                                         |
| `media`          | `el.type === 'picture' && el.media` and the clip is linked or not one the browser plays                                                                                                                                |
| `complex-table`  | `el.type === 'table'` and any of: a cell with `bevel`; a cell whose `text.vert` is set. Merged cells and large tables import as tables                                                                                 |
| `text-layout`    | a text body with a `txWarp` the artboard does not draw (`!warpDrawn`: none of the presets now); or a run with `rawXml`                                                                                                 |
| `animation`      | `getSlideAnimations(slide)` has a media command for a clip the browser cannot play                                                                                                                                     |

**Corpus sweep (2026-10-09).** 23 local decks (776 slides) all imported without an
error. 13 needed compatibility mode: charts (5 decks), media (3), animations, and in 3
decks only a 3D shape on one slide or merged table cells. Those two now import
approximately (a 3D shape drawn flat, merged cells as positioned groups) instead of
sending the whole deck away. Charts are the largest remaining gap. On 2026-10-11 the sweep sent no deck to compatibility mode, and it was
deleted.

**Soft items** go in the import report as `info` or `approx`. Soft items are:

- placeholders, decorations and theme baking;
- mixed and second ea fonts;
- run links, fields, bullets other than "•" or "1.", paragraph spacing,
  super- and subscript and tabs;
- pattern fills, recoloured pictures,
  stretched crops, metafiles without a raster callback and gradient cell fills.

The report has this shape:

```ts
interface ImportReport {
  compat: CompatReason[] // not yet editable, from the table above
  items: Array<{
    code: string // e.g. 'text.vertical-align', 'picture.stretched-crop'
    severity: 'info' | 'approx' | 'lost'
    slide: number // 0-based
    count: number // aggregated per slide and code
  }>
}
```

## Module layout

A new GladOffice package, `packages/pptx-artboard` (Apache-2.0, Svelte-free, loaded on demand so
the pptx engines stay out of the initial bundle; check with
`node tools/check-web-build.mjs`). Its dependencies are `@gladoffice/pptx-engine` and
`@gladoffice/pptx-render`, and `@gladoffice/artboard` for types only.

```
packages/pptx-artboard/src/
  units.ts          EMU_PER_PX = 6350, pt↔px, colours, angles
  svg-path.ts       SVG d → absolute M/L/C/Q/Z (arcs as cubics) → CustGeomPath
  import.ts         openPptx + render tree → ArtboardDocument + ImportReport
    import-context.ts   the report, source, options and per-slide context
    import-fill.ts      fills, picture fills, shadows, strokes, effects
    import-text.ts      text boxes and their runs
    import-nodes.ts     render nodes → elements (shapes, lines, pictures, groups, tables)
    import-motion.ts    animations and transitions
  export.ts         ArtboardDocument → .pptx bytes + ExportNotice
    export-paint.ts     picture loading, fills, backgrounds
    export-shapes.ts    shapes, geometry, effects, lines, connectors
    export-text.ts      text boxes and paragraphs
    export-timing.ts    animations, the timing tree, transitions
  save.ts           savePptxOnto: changed parts only onto the original
    save-slides.ts      slide order, layouts, placeholders, new pages
    save-masters.ts     what Slide Master view changed, and whether a slide leaves it to its layout
    save-elements.ts    element comparison and in-place patches
  index.ts          importPptx(bytes, opts), exportPptx(doc, opts)
```

One entry file per direction (`import.ts`, `export.ts`, `save.ts`), split by
responsibility into the modules listed under it once it no longer stays readable.
The compatibility check (`compatReasons`) joins in step 5.

A fixed-height body (autofit `none` or `shrink`) keeps its anchor as
`TextElement.verticalAlign` (schema 3); a body that grows with its text (`resize`) has
nothing to align. `importPptx` takes an optional `metrics` (`FontMetricsProvider`) so
the browser can lay text out with real font metrics instead of the heuristic ones.

`importPptx` needs `normalizeText` and `textParagraphs` (A/text/runs.ts), `cropGeometry`
(A/utils/crop.ts) and id creation (A/utils/id.ts) at runtime. `@gladoffice/artboard`'s `.`
entry imports Svelte (A/index.ts → `./mount`). So step 0 adds a Svelte-free
`./model` subpath export: types, `text/runs`, `utils/crop`, `utils/id` and `export/gladoffice-file`.

## Implementation order

Each step is spec-first and test-first. Test names are the acceptance names from
`editors.md` where they exist. Schema tests import `validatePptx` and `xmllintAvailable`
from `tools/ooxml-validate/validate-pptx.mjs` (:84, :39) and skip without xmllint, like
E/../tests/ooxml-schema.test.ts:25-28. Locally, put
`~/.local/share/gladoffice-sysdeps/root/usr/bin` on `PATH` (`AGENTS.md`).

0. **Artboard `./model` entry.** Test: `model entry loads without svelte`.
1. **Smallest useful export.** Slide size, page order, solid and gradient backgrounds,
   text boxes with runs, and pictures (png, jpeg and webp through `loadImage`, crop, rotation).
   - `a template becomes a deck and exports a valid pptx`: a presentation template goes
     through `docFromTemplate` (A/utils/factory.ts:41) and `exportPptx`; `validatePptx`
     reports no problems; the re-opened deck has the same slide count and texts.
   - `per-run text styles survive save and export`: re-open and compare b, i, u, strike,
     sz, colour, font and spc for every run.
   - `export uses 6350 EMU per px`: 1920×1080 becomes 12192000×6858000, and 88 px becomes
     44 pt.
2. **Shapes, lines, groups and effects.**
   - `library shapes export as presets or custom geometry`
   - `lines keep endpoints and caps`
   - `one-level groups keep child geometry and z-order`
   - `shadows and opacity export`
3. **Page extensions and timing** (schema 3: `hidden`, `verticalAlign`; `notes` comes from 8b step 1).
   - `speaker notes survive export`
   - `entrance animations map to pptx timing` (done, with transitions and their speed)
   - `page links become slide jumps` (done; element links import too)
   - `gladoffice schema 3 keeps hidden slides and vertical alignment` (done)
4. **Import:** text, pictures, shapes, backgrounds and decorations, with the report.
   - `pptx corpus imports with a report and no crash`: the three local decks, decks built
     by the engine, and an opt-in `CORPUS_DIRS` sweep as in
     E/../tests/corpus-edit-fuzz.test.ts:4.
   - `placeholder deck imports with inherited styles`: fixture 01 gives 88 px titles and
     the `#888888` subtitle.
   - `exported deck re-imports to the same document`: geometry within 1 px, runs equal.
5. **Not yet editable.**
   - `complex pptx lists what the editor cannot edit yet`: the fixtures are built in the test with
     `addChart` (E/chart-insert.ts:344), a diagram `graphicFrame` through
     `appendRawElements` (`addSmartArt` writes a plain shape group, which imports as a
     group), `addMedia` (E/media-insert.ts:178), a right-to-left table, a
     `spin` animation and a `morph` transition.
   - `placeholder-only deck opens in Slides`
   - `entrance animations import; the rest is a reason`: done with step 4, ahead of
     step 6. Tables as groups also landed with step 4.
6. **Remaining (b) extensions:** paragraph fields, `ShapeElement.path`, run `baseline` and
   `link`, image `stretch`. Also tables as groups, animation import, the metafile callback,
   and dropping the `custom-geometry` trigger (done: `ShapeElement.path` shipped with
   schema 3; a preset pptx-render cannot draw imports as a rectangle, approx).
   - `custom geometry round-trips`
   - `tables import as groups`

## Risks and unknowns

- **Corpus.** Only three local `.pptx` files exist (`fixtures/blank/blank.pptx` and
  `packages/pptx-engine/tests/fixtures/01_*`, `05_*`), and none has groups, charts,
  custom geometry or decorations. Real-world coverage needs engine-built fixtures
  (`pptxgenjs` is already a pptx-engine devDependency) and the user's own corpus through
  `CORPUS_DIRS`.
- **Fonts.** Resolved pptx families (Calibri, Arial, Microsoft YaHei…) are mostly not in
  the artboard's hosted manifest. `ensureFont` silently skips unknown families
  (A/fonts/loader.ts:66), so text reflows in a fallback font. Metric-compatible faces exist:
  - Carlito is in `packages/ui/src/fonts`;
  - Arimo is hosted;
  - Caladea and Tinos are not hosted.
    Whether to host Carlito and Caladea, or alias names in the loader, is a decision for the
    user. Import keeps the original family names so export stays faithful.
- **Line metrics.** PowerPoint uses a 1.2 em line box with a bottom-anchored baseline
  (R/text-layout.ts:1001-1012). The artboard uses CSS line boxes. Expect vertical drift of
  a few px per line, and different wrapping where fonts are substituted.
- **Model gaps decide fidelity.** Without the (b) fields `verticalAlign` and per-paragraph
  `align`/`lineHeight`/spacing, most real decks import as approx. The first import
  slice should ship together with at least step 3.
- **Untested PowerPoint acceptance.** The blank deck has no `docProps/app.xml` or
  `core.xml` and minimal masters (E/blank.ts:138-151). It passes the schema gate, but
  PowerPoint, Keynote and Google Slides have not been tried. That is manual, for the user.
- **Fill rule.** Custom geometry with `fillRule: 'evenodd'` (`ring` and similar): the
  DrawingML fill rule for overlapping subpaths has not been verified. Test it in PowerPoint
  or fall back to a preset (`donut`).
- **Duplicated bytes per page.** Decorations (decision 4) and picture backgrounds become
  one element per page, each with its own `data:` URL. A 2 MB master photo on a 40-slide
  deck becomes about 80 MB of `.glad` JSON and memory, and the artboard has no shared media
  table. Two ways out:
  - dedupe by hash into one URL per document (needs a document-level media map);
  - add a `Page.background` image fill, plus a page-level "master" layer.
    Decide before the import slice ships.
- **Bundle and runtime.**
  - pptx-engine and pptx-render (with jszip, fast-xml-parser and opentype.js) must be
    lazy-loaded.
  - `buildRenderSlide` in a browser runs text layout. Pass `HeuristicMetrics`, or skip text
    layout, to keep import fast; geometry does not depend on metrics.
  - EMF and WMF rasterisation needs a canvas, so it is browser-only.
- **Spec wording.** `editors.md` ("masters with placeholders, charts, SmartArt or complex
  tables") and `HANDOVER.md` §4.8b say masters with placeholders trigger compatibility
  mode. The probe shows they flatten (decision 3). Update both to the rule table above
  when this spec is accepted.
- **No theme round trip** (decision 5). Restyling an exported deck in PowerPoint with
  Design → Themes will not recolour it.

## PowerPoint adapter additions (2026-10-10)

- Imported paragraphs retain the existing PPTX layout's resolved marker (glyph, font,
  colour, size, picture and hanging indent), including master bodyStyle levels and
  mixed numbering schemes. Markers stay separate from editable body text and survive
  `.glad` save. Acceptance: `PowerPoint fixture markers survive import and glad save`,
  `PowerPoint master bodyStyle markers retain each level`, and `imported paragraph
markers draw on the canvas and in SVG exports`.
- A numbered marker keeps its scheme (`buAutoNum` type) and `startAt`, not only the number
  it showed: the number is counted again whenever the box draws, as PowerPoint counts it
  (consecutive numbered paragraphs at one level continue; a deeper level neither resets nor
  advances the outer count; an outer paragraph restarts the levels below it; a paragraph
  without a number, a new scheme or another `startAt` restarts its level; blank paragraphs
  show nothing and change nothing). Adding, deleting or reordering paragraphs renumbers
  the list (2026-11-06). A changed box is saved with each paragraph's own marker
  (`buAutoNum` with its scheme and `startAt`, or `buChar`, with its font, colour, size and
  hanging indent); a picture marker stays a picture in a box that keeps its XML, and is saved as a `•`
  in its colour in one written again. Acceptance:
  `imported numbering renumbers after paragraphs are added, deleted or reordered`,
  `an edited imported list saves each paragraph's marker`, and `markers are counted as
PowerPoint counts them`.

The task-specific specifications below supersede earlier unsupported classifications
only for the implemented adapter behavior. Rendering and UI integration remain with
Slides' owner.

- [Picture recoloring](pptx-picture-recolor.md): optional `ImageElement.recolor`
  represents grayscale, two-color duotone, bi-level threshold, or color change with
  alpha semantics. The adapter imports and exports these effects; the renderer draws
  them with `recolorFilter` (`@gladoffice/artboard/model`).
- [Embedded fonts](pptx-embedded-fonts.md) and [MTX](pptx-mtx.md): `importPptx`
  returns decoded `fonts` entries containing family, bold, italic and independent
  font bytes. EOT versions, XOR and bounded MTX v3 decompression are supported;
  malformed/unsupported inputs fail closed. Font-face registration remains pending
  (parity row 48).
- [Built-in table styles](pptx-built-in-table-styles.md): all 74 built-in definitions
  have a reproducible generator and schema tests. [Table round-trip](pptx-table-style-roundtrip.md) now retains styleId, six region
  flags and reversible table-level provenance. Independent review probes pass. The
  structural-edit provenance boundary remains explicit in the specification; the
  `.glad` table-cell sanitizer defect is fixed.

- [Media timing](pptx-media-timing.md): existing media loop and play-animation auto
  trigger now import/export through PowerPoint timing. Source-preserving playback
  edits retain volume/mute and other media metadata, while deleted targets are pruned.
  Desktop playback is a separate interoperability check.

- Retained table image resources are snapshotted separately for slide and style
  relationship scopes, then rebound with bytes and content types on fresh export and
  source patch-save. Picture fills and picture bullets have package-level preservation
  tests. This does not add canvas non-solid-fill rendering.
