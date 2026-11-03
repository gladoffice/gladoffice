<!-- SPDX-License-Identifier: Apache-2.0 -->

# Office test corpus: Word documents

32 `.docx` files, one feature area each, for the Docs editor
(`docs/spec/architecture.md`, Office test corpora). Each one opens and saves through the
Docs editor's own path, and the saved package passes the Office schema check
(`apps/docs/tests/office-compat-save.test.ts`). The pagination corpus stays in
`apps/docs/tests/pagination-corpus`.

## Files

- `01-styles-headings.docx`: Styles and headings. Title and Subtitle styles; Heading 1-4 (built-in, customised); TOC field with cached entries, hyperlinks and PAGEREF; Quote / Intense Quote custom styles; custom paragraph style based on Normal; custom character style; keep-with-next headings.
- `02-lists.docx`: Multi-level lists. bulleted list, 3 levels with different bullet glyphs; numbered list 1. a. i.; legal numbering 1 / 1.1 / 1.1.1 (isLgl); restart numbering (second instance, startOverride); custom start value (starts at 5); upper-roman and upper-letter formats; list with hanging indent and tab suffix vs space suffix; list paragraphs with continuation text (no number).
- `03-tables-basic.docx`: Tables: merges, borders, shading, alignment, layout. horizontally merged cells (gridSpan); vertically merged cells (vMerge); custom borders (thick outer, dashed inner, none); cell shading and banded rows; cell vertical alignment top/center/bottom; paragraph alignment in cells incl. right-aligned numbers; fixed layout with exact column widths; autofit layout (widths from content); table aligned centre and right; cell margins.
- `04-tables-long-header.docx`: Long table with repeating header. header row repeats on every page (tblHeader); two header rows repeated; rows that cannot split across pages (cantSplit); table spanning 3+ pages; percent table width; landscape-free plain A4 portrait.
- `05-tables-nested-floating.docx`: Nested and floating tables. table nested inside a cell (two levels); floating table with text wrapping (tblpPr); table with indent from margin; cell text direction btLr (rotated header); built-in table style reference; empty cells and per-cell borders.
- `06-images-inline.docx`: Inline pictures. inline JPEG and PNG pictures; PNG with transparency; pictures of different sizes in one line; picture centred in its own paragraph with caption; picture inside a table cell; alt text (descr); picture scaled down from a large source.
- `07-images-floating.docx`: Floating pictures and wrapping. wrap square (left and right); wrap tight with polygon; wrap top and bottom; behind text (behindDoc, wrapNone); in front of text (wrapNone); position relative to page / margin / column / paragraph; align left/right/center vs absolute offsets; distance from text.
- `08-textboxes-shapes.docx`: Text boxes and shapes. DrawingML shapes (wps): rectangle, rounded rectangle, ellipse, right arrow, star, callout; shape with text inside (txbx); rotated shape; shape behind text; VML text box (v:shape + v:textbox); text box with multiple formatted paragraphs (sidebar); shapes anchored to margin / paragraph / page.
- `09-sections-orientation.docx`: Sections, orientation, margins, paper sizes. next-page section breaks; portrait A4 → landscape A4 → portrait; Letter paper section; A5 paper section with narrow margins; Legal paper section with wide margins and gutter; section vertical alignment centre (title page); per-section headers.
- `10-columns.docx`: Newspaper columns. continuous section break into 2 equal columns; 3 columns with separator line; unequal column widths (wide + narrow); manual column break; continuous section at end balances columns; single-column heading spanning above columns.
- `11-headers-footers.docx`: Headers and footers. different first page (titlePage); different odd and even pages (evenAndOddHeaders); PAGE field; "Page X of Y" (PAGE / NUMPAGES); STYLEREF Heading 1 running head; picture (logo) in header; left/centre/right tab-aligned header; header bottom border, footer top border; second section with its own headers and page numbering restarting at 1 (NUMPAGES vs SECTIONPAGES).
- `12-footnotes-endnotes.docx`: Footnotes and endnotes. footnotes with reference marks; multi-paragraph footnote; footnote with formatting and a link-like text; many footnotes on one page (footnote area grows); endnotes collected at the end; footnote reference inside a table cell; NOTEREF cross-reference to a footnote.
- `13-comments.docx`: Comments. comment on a word range; comment spanning two paragraphs; reply thread (parent comment); resolved comment; several authors with initials; multi-paragraph comment; comment on a table cell.
- `14-tracked-changes.docx`: Tracked changes. insertions (w:ins); deletions (w:del); replacement (deletion + insertion); formatting change (rPrChange: bold/italic/colour); paragraph property change (pPrChange: alignment, indent); inserted and deleted table rows; revisions by several authors; track revisions setting on.
- `15-hyperlinks-bookmarks.docx`: Hyperlinks, bookmarks, cross-references. external hyperlinks (https, mailto); hyperlink with tooltip (screen tip); bookmarks on headings and on a word range; internal hyperlinks to bookmarks; REF cross-reference (bookmark text); PAGEREF cross-reference (page number); cross-reference "above/below" (\p); HYPERLINK field form.
- `16-equations.docx`: Equations (OMML). inline equations in running text; display equations (oMathPara); fractions, sub/superscripts; square and n-th roots; summation and integral with limits; matrix; brackets and delimiters (stretching); accents (hat, bar), limit (lim); function names (sin, log); equation array aligned at =; equation numbers with a right tab.
- `17-character-formatting.docx`: Fonts and character formatting. bold, italic, bold italic; underline styles: single, double, thick, dotted, dashed, wave, words only, coloured underline; strikethrough and double strikethrough; small caps and all caps; superscript, subscript, raised/lowered position; highlight colours; character shading; font colours; font families: serif, sans, mono, Calibri, Cambria, Times New Roman, Arial, Courier New, Georgia; font sizes 8-36 pt; expanded/condensed character spacing; kerning above 12 pt; emboss, imprint, outline-like effects; hidden text; text border.
- `18-paragraph-formatting.docx`: Paragraph formatting. alignment left/centre/right/justify/distribute; left, right and first-line indents; hanging indent; line spacing single / 1.5 / double / multiple 1.15 / exactly 12 pt / at least 18 pt; space before and after; contextual spacing (no space between same-style paragraphs); keep with next, keep lines together; widow/orphan control off vs on; page break before; paragraph borders and shading; outline level on body text; line numbering suppressed on one paragraph.
- `19-tabs-leaders.docx`: Tab stops and leaders. left, centre, right tab stops; decimal tab aligning numbers on the point; dot, hyphen, underscore and middle-dot leaders; bar tab (vertical line); default tab stops (0.5 in) in body text; tab-built form lines (underscore leader); clear tab inherited from style.
- `20-drop-cap-frames.docx`: Drop caps and text frames. drop cap, 3 lines (framePr dropCap=drop); drop cap, 2 lines, different font and colour; in-margin drop cap (dropCap=margin); positioned text frame (framePr with x/y, width, wrap around); frame with border and shading.
- `21-page-borders-watermark.docx`: Page borders, watermark, page colour. page border (double, coloured) around every page; page border measured from text vs page edge (second section); text watermark “DRAFT” (VML WordArt in header); picture watermark (washed-out picture behind text in header); page background colour (w:background + displayBackgroundShape).
- `22-chinese-typesetting.docx`: Chinese typesetting. docGrid line grid (type=lines, linePitch 312); docGrid character and line grid (linesAndChars, charSpace) in section 2; SimSun / SimHei / KaiTi / FangSong east-Asia fonts with Latin fallback; first-line indent of 2 characters (firstLineChars=200); punctuation compression (characterSpacingControl=compressPunctuation); kinsoku line-breaking rules, automatic spacing between Chinese and Latin text (autoSpaceDE/DN); emphasis marks; phonetic guide (ruby); two lines in one (eastAsianLayout combine); Chinese numbering (Chinese numeral with enumeration comma, parenthesised Chinese numeral, 1.); a Chinese table.
- `23-chinese-vertical.docx`: Chinese vertical text. A vertical section, textDirection tbRl (A4 landscape); horizontal numbers inside vertical text (eastAsianLayout vert); a vertical text box (bodyPr vert=eaVert, VML layout-flow fallback); vertical table cells (tcPr textDirection tbRl); horizontal → vertical → horizontal sections.
- `24-chinese-official-document.docx`: Chinese government official document format (GB/T 9704). GB/T 9704 type area: top 37 mm, bottom 35 mm, left 28 mm, right 26 mm; 22 lines a page × 28 characters a line (docGrid linesAndChars); red header with the issuing authority's mark (FZXiaoBiaoSong, red) and a red separator rule; FangSong_GB2312 size 3 (16 pt) body, SimHei/KaiTi level headings; page numbers "— 1 —", odd pages right and even pages left (odd/even footers); signature and date of issue indented four characters from the right; attachment note with a hanging indent.
- `25-rtl-arabic-hebrew.docx`: Right-to-left: Arabic and Hebrew. Arabic paragraphs (bidi, rtl runs, complex-script font/size); Hebrew paragraphs; Latin words and numbers embedded in RTL text; RTL paragraph aligned start (right) vs justified; RTL numbered list (Arabic-Indic digits) and bullets; RTL table (bidiVisual: first column on the right); LTR paragraph containing an RTL phrase; bold/italic complex-script formatting (bCs/iCs).
- `26-mixed-scripts.docx`: Mixed scripts and languages. Latin with accents (French, German, Polish, Vietnamese, Turkish); Cyrillic (Russian, Ukrainian), Greek; Chinese (simplified and traditional), Japanese (kana + kanji), Korean (Hangul); Arabic and Hebrew runs (rtl) inside LTR paragraphs; Devanagari (Hindi), Thai, Tamil, Bengali; emoji and symbols (Segoe UI Emoji / Symbol / Wingdings sym); per-run language tags (w:lang val/eastAsia/bidi); east-Asian font hint and eastAsia font per run; table of greetings in many scripts.
- `27-long-document.docx`: Long document (~40 pages). ~40 pages for pagination; 12 chapters, Heading 1 with page break before, Heading 2/3; TOC field with cached page numbers (from a LibreOffice layout pass); running header with STYLEREF chapter title; "Page X of Y" footer; tables, bulleted lists and pictures spread through the text; widow/orphan control and keep-with-next across many page boundaries.
- `28-fields-captions.docx`: Fields and captions. DATE, TIME, CREATEDATE, SAVEDATE with format switches; PAGE, NUMPAGES, SECTIONPAGES; AUTHOR, TITLE, FILENAME, NUMWORDS; SEQ Figure / SEQ Table captions (bookmarked); REF to a caption ("see Figure 2"); Table of Figures (TOC \c "Figure") with cached entries; = formula field and IF field; MERGEFIELD placeholder «FirstName»; simple field (fldSimple); field result formatting (\* MERGEFORMAT, \* Upper).
- `29-content-controls-forms.docx`: Content controls and form fields. plain-text content control (inline) with alias/tag; rich-text content control (block, several paragraphs); drop-down list content control; combo box content control; date picker content control; check box content controls (w14:checkbox, checked and unchecked); locked content control (cannot delete); legacy form fields: FORMTEXT, FORMCHECKBOX, FORMDROPDOWN; form laid out in a table.
- `30-charts.docx`: Charts. clustered column chart (3 series × 5 categories) with title, legend, gridlines; pie chart with data labels and custom slice colours; chart parts with cached values and embedded workbook (Edit Data works in Word); charts inline, centred, with captions.
- `31-newsletter-layout.docx`: Newsletter layout (combined). full-width banner picture then continuous 3-column section; floating picture inside a column (square wrap); pull-quote shape anchored in the text; shaded heading bars (paragraph shading); column break before the last story; back to one column for a footer box with borders; Letter paper with narrow margins.
- `32-page-numbering.docx`: Page numbering formats. cover page without a number (titlePage, empty first footer); front matter numbered i, ii, iii (lowerRoman); main text restarting at 1 (decimal); chapter-page numbers 1-1, 2-1 (chapStyle/chapSep with numbered Heading 1); appendix numbered A, B (upperLetter) restarting; page number in the outside margin via odd/even footers; numbers in dashes “– 3 –”.

## How they were made

Generated 2026-11-03 with the npm package `docx` 9.10.0, plus raw OOXML where it has no
API (fields, content controls, shapes, charts, watermark, drop caps). Pictures were
drawn with Pillow. The generator scripts are not committed. Every file passes the
ISO/IEC 29500 Transitional schema check (`tools/ooxml-validate`) and opens in
LibreOffice 26.2.

## Verified in Word

- A numbered list level without `w:start` counts from 0 in Word, not 1.
- An unstyled 5,000-paragraph document is 334 pages in Word, and 334 in GladOffice.

## Differs from LibreOffice: check in Word

GladOffice Docs against LibreOffice 26.2 (PDF export, Carlito/Caladea in place of
Calibri/Cambria, Noto CJK in place of the Chinese fonts). Which one Word matches is
still to be checked.

- `07-images-floating.docx`: Tight wrap: in ours the first text line beside the round logo runs across the top of the picture; LibreOffice wraps it like a square. The top-and-bottom picture also sits a little lower in ours.
- `08-textboxes-shapes.docx`: The rounded callout (wedgeRoundRectCallout) has no pointer in ours (LibreOffice draws it). The VML text box has a border in ours and none in LibreOffice (VML draws a stroke by default, so Word probably shows one).
- `09-sections-orientation.docx`: Title page with vertical alignment centre: ours centres it, LibreOffice leaves it at the top. Ours is probably right.
- `10-columns.docx`: The three columns with separator lines break across columns differently, and the unequal-width section starts in a different place; LibreOffice balances the column text differently.
- `12-footnotes-endnotes.docx`: Endnote numbers: ours 1, 2, 3; LibreOffice i, ii, iii (no endnotePr in the file).
- `14-tracked-changes.docx`: Ours opens with markup hidden: deletions and the deleted table row are left out and insertions look like plain text, with change bars only. LibreOffice shows all markup.
- `15-hyperlinks-bookmarks.docx`: A PAGEREF field stored without a cached result (written by the docx library) is empty in ours; LibreOffice works it out (page 2).
- `16-equations.docx`: The piecewise brace (begChr '{', no end) looks like '(' in ours. The display equations get a light frame in ours (editor UI).
- `18-paragraph-formatting.docx`: Distributed alignment: ours spreads the space between letters; LibreOffice spreads it between words.
- `19-tabs-leaders.docx`: Bar tab: neither renderer draws the vertical bar line (Word does).
- `21-page-borders-watermark.docx`: Section 2's page border: ours repeats section 1's blue double border at the page edge. It should be orange thick-thin, 4 pt from the text, as LibreOffice shows.
- `22-chinese-typesetting.docx`: docGrid line pitch: each line takes one 312-twip grid line in ours and about two in LibreOffice (with Noto CJK in place of SimSun), so we get 2 pages and LibreOffice 3. Check which one Word matches.
- `24-chinese-official-document.docx`: Lines per page: ours fits more on page 1 than LibreOffice. GB/T 9704 expects 22 lines a page; check in Word. Page 2 (the attachment and the signature block) is laid out differently.
- `25-rtl-arabic-hebrew.docx`: The Arabic list formats (arabicAbjad, hindiNumbers) show as 1. 2. 3. in ours; LibreOffice shows أ. ب. ج. and Arabic-Indic digits.
- `27-long-document.docx`: Running head (STYLEREF Heading 1) on pages 1-2: ours shows the cached 'Contents', LibreOffice shows '1 Introduction'. Check the later pages in Word too.
- `29-content-controls-forms.docx`: Legacy FORMDROPDOWN (result index 1) is empty in ours; LibreOffice shows 'Engineering'.
- `30-charts.docx`: Pie chart labels: ours puts the values inside the slices, LibreOffice outside (dLblPos outEnd). The bar chart axis maximum differs (60 against 70).
- `31-newsletter-layout.docx`: The pull-quote shape, anchored in column 2 with top-and-bottom wrap, appears below the footer box in ours, and column 2 starts with a blank gap.
- `32-page-numbering.docx`: Ours has 10 pages and LibreOffice's PDF 8: the odd-page section breaks add blank pages, which LibreOffice's PDF export leaves out. Check the page count and the chapter-page numbers (1-1, 2-1) in Word.

## Licence

Generated by GladOffice for its tests: the text, data and pictures are our own (pictures
drawn by script), Apache-2.0 like the rest of GladOffice (`ASSET-MODIFICATIONS.md`, Office test
corpora). No user documents and no third-party assets.
