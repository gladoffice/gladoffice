<!-- SPDX-License-Identifier: Apache-2.0 -->

# Office test corpus: PowerPoint decks

12 `.pptx` files, one feature area each, for the PowerPoint import
(`docs/spec/architecture.md`, Office test corpora). Each one imports, saves unedited onto
the original with every part kept, and passes the Office schema check when saved after
every element moves by 1 px and when exported as a new deck
(`packages/pptx-artboard/tests/office-fixtures.test.ts`).

## Files

- `01-masters-layouts.pptx`: Masters, layouts and placeholders. custom theme: own colour scheme (Harbour) and font scheme (Georgia headings, Arial body); slide master with gradient background, decorative band and logo mark drawn behind placeholders; master title style (left, bold, 36 pt, tx2) and body bullet styles (coloured bullet chars per level); layouts used: Title Slide, Title and Content, Two Content, Comparison, Section Header, Picture with Caption, Blank; picture placeholder filled with a cropped photo; three body levels inherited from the master; date (datetime1 field), footer text and slide number (slidenum field) placeholders on content slides; 16:9 (13.33 × 7.5 in), layouts rescaled from the 4:3 template.
- `02-text-autofit-columns-bullets.pptx`: Text: autofit, columns, bullets, numbering, spacing. normAutofit with fontScale 62.5 % and lnSpcReduction 20 % (shrink on overflow); spAutoFit (resize shape to fit text) and noAutofit with overflowing text; wrap=none, bottom anchor, custom insets; text columns: numCol 3 and 2 with column spacing; custom bullet characters with colour and point size, Wingdings bullet, picture bullet (buBlip), buNone; auto-numbering: arabicPeriod continued across levels, alphaLcParenBoth, romanUcPeriod startAt 4, circleNumDbPlain; line spacing percent and exact points, space before/after, justified with first-line indent, right aligned; character formatting: bold, italic, underline single/double, strike, small caps, letter spacing, colour, highlight, mono font, subscript/superscript; gradient text fill with outline and shadow; tab stops: left, right, decimal; vertical text vert / vert270 / wordArtVert, rotated shape, bodyPr rot.
- `03-shapes-fills-lines.pptx`: Shapes, fills, lines, effects, connectors. 36 preset shapes (basic, arrows, stars, callouts, flowchart, block arc, gear …), adjust handles on three; solid, transparent (alpha), linear gradient, 3-stop radial gradient, fade-to-transparent gradient; pattern fills (wdUpDiag, lgCheck, smGrid, divot), stretched picture fill, tiled texture fill; line dash styles, widths 1–6 pt, arrowheads (triangle, arrow, stealth, diamond, oval) with sizes; compound line (thickThin), gradient outline with round cap/join; effects: outer shadow, inner shadow, glow, soft edges, reflection, bevel (scene3d/sp3d); straight, elbow and curved connectors glued to shapes (stCxn/endCxn) with arrowheads; freeform polygon and custom geometry with cubic Béziers and arcTo (two paths, one stroke-only).
- `04-tables.pptx`: Tables. built-in table styles by GUID: Medium Style 2 – Accent 1, Medium Style 2, Light Style 2 – Accent 1, Medium Style 4; style options: header row, total row, first/last column, banded rows, banded columns; custom table style defined in tableStyles.xml (Harbour Ledger); horizontal merges (gridSpan/hMerge), vertical merges (rowSpan/vMerge), 2 × 2 block merge; No Style table with explicit cell borders: thick red outer, dashed inner, diagonal (lnTlToBr), none; cell fills: solid, none, gradient; cell margins 0.3 in; vertical anchors top/middle/bottom, paragraph alignment left/centre/right; explicit column widths and row heights, 12-row dense table with right-aligned numbers.
- `05-charts.pptx`: Charts (embedded workbooks). clustered column with data labels, axis titles, gridlines, fixed max and major unit, number format; 100 % stacked bar with white data labels; line with markers (dashed series, smoothed series, gaps for missing values); stacked area; pie with category + value labels outside, per-point colours, exploded slice; doughnut with two series (rings), hole size 45 %; XY scatter with two series, marker styles, linear trendline; combo: clustered columns + line on a secondary value axis (right); legend positions bottom, top, right.
- `06-smartart.pptx`: SmartArt. two SmartArt graphics (Basic Block List layout, urn:…/layout/default); diagram parts: data model, layout definition, quick style (simple1), colours (accent1_2); pre-rendered drawing part (dsp:drawing, linked via dataModelExt) for readers without a layout engine; five-item list in a 3 + 2 snake layout; four items with child points shown as bullets inside each block.
- `07-images-crop-rotate-mask.pptx`: Pictures: crop, rotate, mask, effects. JPEG and PNG (with alpha) pictures; srcRect cropping: square crop, band crop, negative crop (padding) with a border; aspect ratio kept vs stretched; rotation 15° / −30° / 180°, flipH, flipV; pictures in shapes: ellipse, rounded rectangle (with 4 pt outline), hexagon, star, heart, snipped corners; alphaModFix 50 % over a pattern, grayscale, duotone, brightness/contrast (lum), biLevel; picture styles: white frame + drop shadow, soft edges, reflection.
- `08-groups-zorder.pptx`: Groups and z-order. outer group containing a group and a nested group of groups (three levels) plus connectors; group rotated 20°, group flipped horizontally, group scaled 60 % (ext ≠ chExt); z-order by shape-tree order: stacked rectangles, one shape sent to back, one brought to front; translucent overlay (alpha) above both stacks; group placed between two ungrouped shapes (one behind, one translucent in front).
- `09-transitions-animations.pptx`: Transitions and animations. transitions: fade (slow), push up, wipe right, cover left with auto-advance after 6 s, split vertical out; PowerPoint 2010 vortex transition in mc:AlternateContent with a fade fallback; entrance effects: appear/fade, fly in from bottom, wipe, zoom; emphasis: grow/shrink (animScale), spin (animRot), fill colour change (animClr); exit: fade out, fly out to the right; custom motion path (animMotion) starting automatically with the slide; bullets built one paragraph per click (bldP build=p); with previous / after previous chains within one click; effect that starts by itself (onBegin); click trigger on a button shape revealing an answer (interactive sequence).
- `10-notes-sections-links.pptx`: Speaker notes, sections, hyperlinks and actions. speaker notes on every content slide (multi-paragraph); four sections (p14:sectionLst): Introduction, Getting started, Using the portal, Support; agenda text hyperlinks that jump to slides (ppaction://hlinksldjump); shape linking to the last slide, picture with an external hyperlink; external URL and mailto (with subject) links in text; hover hyperlink (hlinkHover) on a shape; action buttons: previous, home (first), next, last (hlinkshowjump), end-show button.
- `11-media-video-audio.pptx`: Video and audio. embedded MP4 (H.264 + AAC, 2 s, 320×180) with poster frame, plays on click; same MP4 starting automatically with the slide (after previous), with a 3 pt frame; embedded MP3 (2 s) behind a speaker icon, plays on click; video/audio + p14:media relationships, p:video / p:audio media nodes, mediacall playFrom commands.
- `12-cjk-rtl-4x3.pptx`: CJK and right-to-left text, 4:3. 4:3 slide size (10 × 7.5 in); Simplified and Traditional Chinese with ea fonts (Microsoft YaHei / JhengHei) and language tags; Chinese punctuation (quotes, brackets, dash, ellipsis) and mixed Latin text; Japanese (Yu Gothic) incl. kana, half-width katakana, full-width Latin, kinsoku line breaking; Korean (Malgun Gothic) with word-based wrapping and mixed hanja/Latin; vertical East Asian text (eaVert) for Japanese and a Chinese poem, mongolianVert; Arabic and Hebrew right-to-left paragraphs (rtl=1, right aligned, rtlCol), Arabic numbered list (arabic1Minus); mixed bidirectional runs (Latin inside RTL, Arabic inside LTR); table with CJK and RTL cells, RTL title.

## How they were made

Generated 2026-11-03 with Python: python-pptx 1.0.2, with lxml 6.1.3 adding raw OOXML
where python-pptx has no API (masters, SmartArt, animations, media, sections), and
Pillow 13.0.0 for the pictures. The video and audio in `11-media-video-audio.pptx` are
2-second synthetic clips. The generator scripts are not committed. Every file passes the
ISO/IEC 29500 Transitional schema check (`tools/ooxml-validate`) and opens in
LibreOffice.

## Checked in PowerPoint

PowerPoint 2024 (16.0.17932, Windows, PDF export, 2026-11-03) against GladOffice (Export ›
PDF, main at cffe502f01) and LibreOffice 26.2. Slide counts match. PowerPoint confirms each
item GladOffice draws differently from LibreOffice, so all of them are GladOffice bugs:

- `01-masters-layouts.pptx`: level 2-3 master bullets fixed (orange en dash and small
  dot); titles are Georgia (serif). The footer date field reads 2026-11-03 (GladOffice:
  11/3/2026).
- `02-text-autofit-columns-bullets.pptx`: fixed Wingdings check, en dash, hollow-circle and
  picture bullets; fixed alphaLcParenBoth, romanUcPeriod from IV and circled numbers, which
  renumber when paragraphs are added, deleted or moved. Remaining: exact line
  spacing, first-line indent and tab stops; gradient text with outline and shadow; the
  bodyPr rot 90° text.
- `03-shapes-fills-lines.pptx`: line widths, oval line end, compound and gradient outlines,
  both connectors and the two-wave freeform. Fixed import/rendering: exact preset dash
  lengths, sized triangle/arrow/stealth/diamond/oval ends, axis-aligned connectors and
  both wave paths. Widths and compound outlines already draw; unequal thick-thin bands
  remain approximate. LibreOffice draws the pattern fills wrong.
- `04-tables.pptx`: fixed import/rendering and save: dashed inner borders, the
  top-left to bottom-right diagonal line and the gradient cell fill.
- `05-charts.pptx`: fixed: scatter x values per series (axis 0-150), markers and linear
  trendline; two doughnut rings with a 45 % hole; pie label text "Retail, 38%" (authored
  separators retained); secondary axis in %; line markers; column axis to 2,000; the
  trendline's legend entry "Linear (Urban routes)" after the series, with its dashed line,
  and the scatter legend in the marker colours; the stacked-bar legend above the plot in
  series order On time, Late, Lost (only a side legend lists horizontal bars bottom-up).
  Fixed 2026-11-07: pie labels outside the slices (`outEnd`; the pie shrinks to make
  room, long labels break onto two lines); legend entries show each line series' line
  sample and marker, and the scatter series' marker shapes (circle, triangle).
- `06-smartart.pptx`: the labels and child bullets are drawn; the child bullets are
  paragraph markers (saved as PowerPoint bullets when a diagram is edited), and the block
  labels are centred in their blocks as the drawing part says (PowerPoint's PDF, laid out
  again from the diagram, puts them left).
- `07-images-crop-rotate-mask.pptx`: brightness/contrast (a:lum), soft edges and the
  reflection are applied.
- `08-groups-zorder.pptx`: the flipH group is flipped. Shape text is covered by later
  shapes ('A (sent to back)', the band text under G1); GladOffice draws it on top.
- `09-transitions-animations.pptx`: the chevron labels are shown; 'Grow' and 'Zoom in
  (with)' are centred.
- `11-media-video-audio.pptx`: the video keeps its 3 pt frame; no play button is printed
  (GladOffice prints one on the video and the audio icon).
- `12-cjk-rtl-4x3.pptx`: the mongolianVert text box is rotated and the Arabic list is
  numbered أ. ب. (GladOffice and LibreOffice do neither).

## Licence

Generated by GladOffice for its tests: the text, data and pictures are our own (pictures
drawn by script), Apache-2.0 like the rest of GladOffice (`ASSET-MODIFICATIONS.md`, Office test
corpora). No user documents and no third-party assets.
