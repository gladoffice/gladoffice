<!-- SPDX-License-Identifier: Apache-2.0 -->

# Office test corpus: Excel workbooks

31 `.xlsx` workbooks, one feature area each, for the Sheets editor
(`docs/spec/architecture.md`, Office test corpora): 30 files here, and 28 is generated at
test time (below). Each one opens through the real
WebAssembly engine and the Sheets bridge, saves unedited with every part kept, and saved
after one cell changes passes the Office schema check
(`apps/sheets/tests/office-fixtures.test.ts`).

## Files

- `01-number-formats.xlsx`: Number formats. General, fixed decimals, thousands separator; negative numbers in red with parentheses; currency USD/EUR/GBP/JPY/CNY with locale tags; accounting format incl. zero dash and negatives; percent 0% and 0.00%; scientific notation; fractions (# ?/?, # ??/??, eighths); dates: ISO, built-in m/d/yyyy, long weekday, d-mmm-yy, mmmm yyyy; times: 12-hour AM/PM, seconds, milliseconds; elapsed time [h]:mm and [mm]:ss; custom: leading zeros, phone mask, conditional sections with M/K scaling; colour sections [Blue]/[Red]/[Green], literal text, text @, hidden ;;;; repeat-character padding (* ); invoice sheet with accounting/date/percent formats and formulas.
- `02-fonts-fills-borders.xlsx`: Fonts, fills and borders. font families Calibri/Arial/Times New Roman/Courier New/Georgia/Verdana, sizes 8-20; bold, italic, single/double/accounting underline, strikethrough; superscript/subscript, font colours, outline and shadow flags; rich text runs in one cell (mixed bold/colour/superscript/subscript); solid fills in six colours with contrasting text; all 18 pattern fills with foreground/background colours; all 13 border styles, coloured borders, per-side borders; diagonal up/down/both borders; bordered table with header fill and double-line total row.
- `03-alignment-wrap-rotation.xlsx`: Alignment, wrap and rotation. horizontal: left, center, right, fill, justify, center across selection, distributed; vertical: top, center, bottom, justify, distributed; indent levels 0-3 and right indent on numbers; wrap text with taller rows, manual line breaks (Alt+Enter); shrink to fit, text overflow into empty neighbours; rotated headers +90/+45/0/-45/-90, stacked vertical text (270); rotation 30 and -15 degrees; default row height 30 pt.
- `04-merged-cells.xlsx`: Merged cells. title merged across 14 columns with fill; two-level header: quarter groups merged over three month columns; vertically merged region labels with 90° rotation; 2×2 merged corner header; merged full-width note with wrapped text; merged cell holding a SUM formula; form layout with label/value merges and a 4×5 merged text block.
- `05-sizes-hidden-rows-cols.xlsx`: Column widths, row heights, hidden rows and columns. custom column widths from 2.5 to 60 characters and one in pixels; hidden columns G and J:K; hidden rows 7-9; tall row (40 pt), very short row (8 pt, clipped text); default row height 18 pt on the first sheet; second sheet with zeroHeight default (unused rows hidden); wrapped header row 42 pt.
- `06-views-freeze-split.xlsx`: Views: freeze panes, split, gridlines, zoom. freeze first row and first column, selection C5; frozen header row with the body scrolled to row 121 (active sheet); split panes (unfrozen) horizontally and vertically; gridlines and row/column headings hidden, zoom 150%; page layout view with header, zoom 75%; page break preview with manual breaks, zoom 60%; zoom 50% with scrolled top-left cell and a range selection; workbook window size and tab ratio.
- `07-multi-sheets-hidden-tabs.xlsx`: Multiple sheets, hidden sheets and tab colours. seven sheets, the fourth (Q1 Summary) active; tab colours on five sheets; hidden sheet (Lookup) and very hidden sheet (Config); cross-sheet references and a 3-D SUM over January:March; sheet names with spaces, apostrophe and parentheses (quoted references).
- `08-formulas-basic-shared.xlsx`: Basic formulas, references and shared formulas. arithmetic and operator precedence (^, *, /, +, -, %, &); SUM, AVERAGE, MIN, MAX, COUNT, ROUND (incl. negative digits), IF, TEXT; absolute ($B$1), relative and mixed ($A2*B$1) references; shared formulas (t="shared") in five budget columns, a 10×10 table and a running balance; share-of-total with an absolute total reference; boolean comparison result; cached values for every formula.
- `09-lookup-functions.xlsx`: Lookup and conditional aggregation functions. VLOOKUP exact (FALSE) and approximate (TRUE) match; XLOOKUP with if-not-found text, match mode -1 (next smaller); INDEX/MATCH; LOOKUP, HLOOKUP, CHOOSE; SUMIFS, COUNTIFS (one and two criteria), AVERAGEIFS; IFERROR around a lookup, a deliberately missing code (#N/A cached); cross-sheet absolute ranges.
- `10-text-date-functions.xlsx`: Text and date functions. TRIM, PROPER, UPPER, LOWER, LEN, LEFT, MID, RIGHT, VALUE; FIND, SEARCH, SUBSTITUTE, REPLACE, CONCAT, TEXTJOIN, REPT, EXACT, CHAR, CODE; TEXTBEFORE / TEXTAFTER (Excel 365); TEXT with number and date masks; DATE, YEAR/MONTH/DAY, EDATE, EOMONTH, DATEDIF, NETWORKDAYS, WORKDAY; WEEKDAY, WEEKNUM, ISOWEEKNUM, TIME, HOUR/MINUTE, DATEVALUE, YEARFRAC; volatile TODAY() with a cached value; formula text shown next to each result.
- `11-cross-sheet-named-ranges.xlsx`: Cross-sheet references and named ranges. workbook-scoped names for a cell, a range and a constant (VAT_Rate, Rates, OrderEUR, GrowthFactor); sheet-scoped names (Orders!LocalNote, Summary!Target); formulas using names: SUM(OrderEUR), VLOOKUP(...,Rates,...), ROWS(Rates); quoted sheet name with a space ('Exchange Rates'!B3); cross-sheet VLOOKUP with absolute range and MAX over another sheet; summary sheet active (third sheet).
- `12-dynamic-arrays-errors.xlsx`: Dynamic arrays, legacy array formulas and errors. SORT, FILTER (with if-empty), UNIQUE, SEQUENCE spills with cached spill values; spill reference F2# (stored as _xlfn.ANCHORARRAY) and LET (names as _xlpm.); legacy CSE array formulas, single- and multi-cell; error values #DIV/0!, #N/A, #NAME?, #VALUE!, #REF!, #NUM!, #NULL! cached as t="e"; IFERROR, IFNA, ISERROR, ERROR.TYPE, NA(), error propagation; boolean results (TRUE/FALSE) from comparisons; ignored-errors setting.
- `13-cf-cell-rules.xlsx`: Conditional formatting: cell rules. cell value >=, <, between, not between, == 0, < cell reference; top 3 items, bottom 20 percent; above average, one standard deviation below; duplicate and unique values; text contains / begins with; date greater than, time period "last week"; blanks; multiple overlapping rules on one range with fill/font/border formats.
- `14-cf-scales-bars-icons.xlsx`: Conditional formatting: colour scales, data bars, icon sets, sparklines. 3-colour scale (blue-white-red) on a temperature grid; 2-colour scale on rainfall; data bars: gradient, solid with negative colour and middle axis, bar only with border; icon sets: 3 arrows, 3 traffic lights reversed, 5 ratings, 3 symbols with number thresholds; two rules on one range (data bar + icons); sparklines (x14 extension): line with markers/high/low, column, win/loss.
- `15-cf-formula-rules.xlsx`: Conditional formatting: formula rules. whole-row rules with mixed references ($D2="Done", "Blocked"); stop-if-true on the first rule; overdue dates with AND(..<TODAY(), ..); zebra banding with MOD(ROW(),2); max-in-range border, COUNTIF-based highlights; calendar: out-of-month greyed, holidays from a list, weekends by WEEKDAY; rule priority across overlapping ranges.
- `16-data-validation.xlsx`: Data validation. list from a cell range on another sheet, from a named range and a literal list; whole number between, decimal ≤, date between, time between, text length = / ≤; custom formulas (contains @, unique via COUNTIF), date ≥ TODAY(); not-between decimal with blanks disallowed; input titles/messages; error styles stop, warning and information; in-cell dropdown arrow suppressed; input message without a rule (type any); existing invalid values entered before the rules.
- `17-tables.xlsx`: Tables (ListObjects). table with style Medium 2, header row, autofilter buttons, banded rows; totals row with sum, count, average, max and a label; calculated columns using [@Qty]*[@Price] and SUBTOTAL(109,[Amount]); structured references outside the table: [#Totals], [#Data], [#All], [#Headers]; Light 9 table with banded columns, first and last column emphasis; table without a header row and without autofilter (Dark 4); unstyled table (style none).
- `18-autofilter-sort.xlsx`: AutoFilter and sort state. autofilter with two active criteria (Region = East, Amount > 1000) and matching hidden rows; value-list filter (Product in Laptop, Dock) with hidden rows; autofilter buttons without criteria; sortState: descending by Amount, ascending by Product, ascending by Rep (data pre-sorted); filter database defined name written by the writer.
- `19-charts-column-bar.xlsx`: Charts: column and bar. clustered column with chart title, axis titles, gridline colour, legend at bottom; stacked column with data labels, legend right; 100% stacked bar with percent axis, reversed category axis, legend top; bar with one highlighted data point, fixed axis min/major unit, no legend; gradient-filled column with percentage error bars, chart/plot area fills.
- `20-charts-line-pie-scatter.xlsx`: Charts: line, pie, doughnut, scatter, area, radar. line chart with circle markers, line colours/widths, one smoothed series; pie with category+percent labels outside with leader lines, custom point colours, 45° rotation; doughnut with 55% hole and percent labels; scatter with markers and linear trendline showing equation and R²; scatter with straight lines and markers; stacked area, filled radar; series on other sheets than the chart.
- `21-charts-combo-chartsheet.xlsx`: Charts: combo, date axis and chart sheet. combo chart: clustered columns + dashed line on a secondary percent axis; line chart on a date axis (weekly major unit) with 7-day moving-average trendline; chartsheet (active) with a stacked column chart and data table below the plot; tab colour on the chartsheet.
- `22-images-shapes.xlsx`: Images and shapes. transparent PNG logo, scaled JPEG with offsets, image with hyperlink and tooltip; anchoring: move-and-size, move-only, absolute (object_position 1/2/3); stretched image (non-uniform scale); text boxes: plain multi-line, formatted (fill, border, bold white centred), linked to a cell; preset shapes: rectangle, ellipse, rounded rectangle, right arrow, star, callout, decision, hexagon; straight connector with arrow head, rotated rectangle with gradient fill; alt text (descriptions) on pictures; pictures in cells (Excel 365 IMAGE-in-cell / rich value data) on the second sheet.
- `23-comments-hyperlinks.xlsx`: Notes (comments) and hyperlinks. legacy notes with authors, multi-line note, always-visible note, resized and coloured note, custom font; note on a header cell; external URLs (with query/anchor), mailto with subject, ftp; internal links to a cell, a range and a defined name; links to an external workbook, with and without a sheet location; screen tips, display text, HYPERLINK() formula, styled link cell.
- `24-print-setup.xlsx`: Print setup. landscape A4, custom margins, header/footer margins; header with picture (&G), font codes, date/time; footer with sheet name, Page &P of &N, file name; print area, print titles (repeat row 3 and column A); manual horizontal page breaks, fit to 1 page wide; print gridlines and row/column headings, centred horizontally; second sheet: Letter portrait, 85% scale, over-then-down order, first page number 3, black and white, centred vertically; different first page and odd/even headers and footers; vertical and horizontal manual breaks.
- `25-protection.xlsx`: Sheet and workbook protection. sheet protection with password, allowing format cells, sort, autofilter; unlocked input cells (yellow) among locked cells; hidden formulas (formula bar shows nothing when protected); allow-edit range with its own password (protectedRanges); second sheet protected without password, locked cells not selectable; workbook structure protection (lockStructure).
- `26-outline-grouping.xlsx`: Outline: grouped rows and columns. two-level row groups (details level 2, group totals level 1); one row group collapsed (hidden details, collapsed flag on summary row); column groups for months under quarter totals; Q2 months collapsed; summary rows below and summary columns right (default); second sheet: summary rows above details, three outline levels, outline symbols; SUBTOTAL(9,...) totals that ignore nested subtotals.
- `27-cjk-rtl.xlsx`: CJK and right-to-left text. Simplified Chinese sheet name and data, Microsoft YaHei/SimHei/SimSun fonts; CNY currency, Chinese year-month-day date format, Chinese weekday format, DBNum2 financial numerals; merged wrapped Chinese paragraph, vertical stacked CJK text (textRotation 255); Japanese sheet (Yu Gothic, MS Mincho) with Japanese era date format; Korean sheet (Malgun Gothic) with KRW currency; Arabic sheet: right-to-left sheet direction, RTL reading order, AED currency, mixed Latin/Arabic text; Hebrew right-to-left sheet with mixed text.
- `28-large-50k-rows.xlsx` (not committed; generated into a temporary folder by `apps/sheets/tests/helpers/large-sheet.ts`, the same bytes every run): Large sheet: 50 000 rows × 10 columns. 50 000 data rows plus header (500 000 cells); mixed types: integers, dates, times, inline strings, decimals, booleans; 50 000 formulas (=G*H) with cached values; styled header, frozen header row and autofilter over the whole range; `fullCalcOnLoad`.
- `29-pivot-table.xlsx`: Pivot table. pivot cache definition over Data!A1:D61 with shared items and 60 cached records; pivot table: rows Region, columns Product, values Sum of Sales (#,##0); report filter (page field) Quarter = (All); row and column grand totals, PivotStyleMedium9; rendered pivot values also written to the cells (shows without refresh); hand-written pivot parts (XlsxWriter has no pivot support).
- `30-date-system-1904.xlsx`: 1904 date system. workbook date1904 flag; dates, clock times and [h]:mm durations; negative time differences with [h]:mm;-[h]:mm (allowed in 1904 mode); cached serial values computed for the 1904 epoch (DATE → 44867); serial 0 and 1.5 shown as dates, 1904-02-29 leap day.
- `31-distributed-alignment.xlsx`: Distributed alignment. horizontal distributed on Latin text (one line, one word, wrapped), CJK text (per character, indent 2, wrapped), mixed Latin and CJK, a number; justifyLastLine (Excel's "Justify distributed"); vertical distributed with three lines, one line, and both directions at once; thin cell borders.

## How they were made

Generated 2026-11-03 with Python: XlsxWriter 3.3.1, with lxml 6.1.3 patching the XML
where XlsxWriter lacks a feature (pivot table, 1904 dates, protection details and
similar), Pillow 13.0.0 for the pictures and openpyxl 3.1.5 for checks. The generator
scripts are not committed. `31-distributed-alignment.xlsx` was added 2026-11-10 with
openpyxl 3.1.5. Every file passes the ISO/IEC 29500 Transitional schema check
(`tools/ooxml-validate`) and opens in LibreOffice. `28-large-50k-rows.xlsx` (2.7 MB) was
the one large file; since 2026-11-04 (owner decision) a TypeScript generator
(`apps/sheets/tests/helpers/large-sheet.ts`, JSZip and XML strings, seeded random rows)
builds an equivalent workbook at test time instead. The notes on 28 below were made on the
XlsxWriter file.

## Verified

- 836 formula values in 18 workbooks were compared in GladOffice with the cached values
  and with LibreOffice after a full recalculation. Apart from display formatting, they
  agree except `YEARFRAC(start, end, 1)` (10) and `DATE` in the 1904 system (30), listed
  below.
- `SUBTOTAL(101, [Price])` and other structured references in a totals row (17):
  GladOffice gives Excel's cached value; LibreOffice gives `#NAME?`.

## Checked in Excel

Excel 2024 (16.0.17932, Windows, PDF export of every sheet, 2026-11-03) against GladOffice
Sheets (first view and File › Export PDF of the active sheet, main at cffe502f01) and
LibreOffice 26.2. Excel recalculates on open (`fullCalcOnLoad`), so its PDF shows its own
values.

- `12-dynamic-arrays-errors.xlsx`: Excel could not open the first version of this file
  (no repair offered). It stored the spill reference and the LET name as typed
  (`ROWS(F2#)`, `LET(avg,…)`); Excel's file form is `ROWS(_xlfn.ANCHORARRAY(F2))` and
  `_xlfn.LET(_xlpm.avg,…,_xlpm.avg)`. Fixed 2026-11-03; the fixed file still has to be
  opened in Excel once. GladOffice's save wrote a typed `F2#`, LET name or `@` the same
  invalid way, and its formula bar showed `ANCHORARRAY(F2)` and `_xlpm.avg`; both fixed
  2026-11-03 (file form on save, Excel's form on open). A typed `=F2#` alone is saved as
  a dynamic array (`t="array"`, `cm="1"`) since 2026-11-06, so Excel spills it.
- `17-tables.xlsx`: Excel shows `#NAME?` for `COUNTA(SalesTbl[#Data])/COLUMNS(SalesTbl)`
  (K4): the file stores the bare table name, Excel's file form is `SalesTbl[]`.
  GladOffice computes 24. The totals-row SUBTOTAL references give Excel's values, as in
  GladOffice (LibreOffice: `#NAME?`).
- `15-cf-formula-rules.xlsx`: Excel bands the even rows and highlights 'High' on rows 8,
  9 and 14, as GladOffice does; LibreOffice highlights row 9 only.
- `02-fonts-fills-borders.xlsx`: Excel grows the rows with larger fonts, draws whole-cell
  superscript/subscript, double and accounting underlines. GladOffice now does too.
- `03-alignment-wrap-rotation.xlsx`: Excel repeats 'fill' text, wraps 'justify' and spreads
  'distributed'. GladOffice now repeats fill and wraps/justifies justify; distributed
  remains unsupported (out of scope, owner decision 2026-11-04).
- `10-text-date-functions.xlsx`: Excel's YEARFRAC is 0.7562; GladOffice 0.7578.
- `13-cf-cell-rules.xlsx`: Excel applies both aboveAverage rules; fixed in GladOffice
  2026-11-04 (matching highlighted rows covered by unit tests).
- `16-data-validation.xlsx`: Excel lets the A6 note overflow into B6; GladOffice now
  does too (empty list-validation cells no longer block overflow, 2026-11-04).
- `19-charts-column-bar.xlsx`: Excel draws the highlighted December bar red; fixed in
  GladOffice 2026-11-04 (real workbook import and SVG fill covered by unit tests).
- `20-charts-line-pie-scatter.xlsx`: Excel smooths the Online line and draws the scatter
  trendline with equation and R²; fixed in GladOffice 2026-11-04 (native import and
  SVG unit tests; equation `y = 0.7266x + 4.0516`, `R² = 0.9351`).
- `21-charts-combo-chartsheet.xlsx`: Excel prints the chartsheet as a page of its own
  (landscape, the chart filling the page, a data table below the plot). GladOffice opens
  the chart sheet as a tab and keeps it on save; its print and PDF were an empty page
  and are now one landscape page with the chart (2026-11-06). The data table below the
  plot is drawn as Excel draws it (categories, then Wholesale, Retail, Online with their
  keys and values, all borders; 2026-11-07, needs the rebuilt xlsx WASM).
- `22-images-shapes.xlsx`: Excel draws the connector's arrowhead; GladOffice does not.
- `27-cjk-rtl.xlsx`: GladOffice now grows the title row like Excel and shows the [DBNum2]
  financial numerals (12345 as Excel shows it, 2026-11-06).
- `30-date-system-1904.xlsx`: Excel gives DATE(2026,11,3) = 44867, durations -1:00,
  -1:15, -1:30 and 0:00; GladOffice 46329 and ########.
- `06-views-freeze-split.xlsx`, `14-cf-scales-bars-icons.xlsx`,
  `28-large-50k-rows.xlsx`: not checkable from a printout; the GladOffice notes below stand.

## Differs from LibreOffice: GladOffice notes

GladOffice Sheets (first view) against LibreOffice (each sheet exported as a page). Fonts
such as Calibri are not installed, so compare layout, not glyphs. Items settled in Excel
are listed above.

- `06-views-freeze-split.xlsx`: The active sheet 'Freeze scrolled' opens at row 2 instead of the saved scroll position (pane topLeftCell A121).
- `14-cf-scales-bars-icons.xlsx`: **GladOffice bug.** Opening logs page errors '[Engine]: cannot subscribe to rect changes when container is not set!' (the sheet still renders; colour scales, data bars, icon sets and sparklines look right).
- `28-large-50k-rows.xlsx`: Opens in ~7.5 s, but the status bar says 'Formulas recalculated from your edits (18000 cells, engine fallback)' although nothing was edited.

## Licence

Generated by GladOffice for its tests: the text, data and pictures are our own (pictures
drawn by script), Apache-2.0 like the rest of GladOffice (`ASSET-MODIFICATIONS.md`, Office test
corpora). No user documents and no third-party assets.
