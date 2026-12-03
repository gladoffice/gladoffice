# Sorting & layout guide (layout)

## Sorting

`{op:"sortRange", sheetId, range:"A1:C10", byColumn:"B", order:"asc"|"desc", thenBy?:[{column:"A", order:"asc"|"desc"}], hasHeader?:true}`

- Multi-level sort (the Sort dialog's "Then by"): `thenBy` lists up to 63 more keys in order; rows that tie on byColumn are ordered by the first thenBy key, then the next. Every key must be inside range and name a different column. Example: by Region ascending, then Amount descending: `byColumn:"A", order:"asc", thenBy:[{column:"C", order:"desc"}]`.
- Stable sort by **current values**: numbers < text < booleans; blank cells always sort last regardless of direction; string comparison is number-aware (item2 < item10).
- byColumn must fall within range; when hasHeader is true the first row does not participate in the sort.
- Ranges of ≤2000 cells expand into per-cell changes in the preview (with concurrency protection), so the user can see each cell's before/after values; the range must be loaded first (read_range loads it).
- Larger ranges (up to 200,000 cells) apply as one range-level operation: the executor loads each region itself and writes the reordered rows in bulk — no per-cell preview.
- Only values move; each cell's formatting stays at its position (unlike Excel, which drags formats along with rows). On a column with mixed number formats the moved values take on the format of the row they land in.
- **A range containing formulas is rejected outright** — moving formula text silently changes what relative references point at. Explain the reason to the user (you may suggest converting the formula column to values first); do not try to work around it.
- Sort the whole table together: range must cover all related columns — sorting a single column tears rows apart.

## Merging

- `{op:"mergeCells", sheetId, range:"A1:C1"}` — rejected if it overlaps an existing merged region; needs at least two cells.
- `{op:"unmergeCells", sheetId, range}` — clears all merges intersecting the range.
- Merging is mainly for title rows/category headers; avoid merging in data regions (it breaks sorting and formula filling).
- For title-like content prefer "merge + center + fill color" over scattered standalone cells.

## Row height & column width

- `{op:"setRowHeight", sheetId, row:2, count?:1, heightPoints:24}` — height in points (2–409).
- `{op:"setColWidth", sheetId, column:"B", count?:1, widthPx:120}` — width in pixels (10–2000).
- `{op:"autofitColWidth", sheetId, column:"A", count?:1}` — Home › Format › AutoFit Column Width: each whole column takes the width of its widest content, measured by the editor (you cannot measure text yourself, so use this instead of guessing a widthPx). Shows that sheet.
- `{op:"autofitRowHeight", sheetId, row:2, count?:1}` — AutoFit Row Height: the whole rows go back to automatic height, fitted to wrapped text and large fonts.
- Ops apply in order, so write the values first and autofit after them in the same batch.
- Give report title rows extra height (e.g. 24–28pt); size data columns so content doesn't overflow (autofitColWidth), and keep similar columns the same width.

## Hiding rows/columns

- `{op:"setRowsHidden", sheetId, row:5, count?:1, hidden:true|false}` — row is 1-based; hidden:false unhides.
- `{op:"setColsHidden", sheetId, column:"C", count?:1, hidden:true|false}`
- Hiding doesn't delete data and formula references are unaffected; good for hiding helper-calculation columns. To delete data use deleteRows/deleteCols (mind the batching discipline).

## Group / Outline

- `{op:"groupRows", sheetId, row:2, count:10, action?:"group"|"ungroup"|"hide_detail"|"show_detail"}` and `{op:"groupCols", sheetId, column:"B", count:3, action?}` — Data › Outline. `group` (the default) raises the outline level of the span by one (up to 8 levels), `ungroup` lowers it; `hide_detail` hides the span and marks the summary row/column right after it collapsed, `show_detail` shows it again. Group the detail rows only, not the total row below them. Written into the file on save.

## Freeze panes

`{op:"setFreeze", sheetId, rows:1, columns:0}` — freezes the top rows rows and left columns columns; `rows:0, columns:0` unfreezes. Takes effect on the canvas immediately and is written into the file on save. Typical use: freeze the header row with `rows:1`.

## Page setup (printing)

`{op:"setPageSetup", sheetId, orientation?, paperSize?, scale?, fitToWidth?, fitToHeight?, margins?, printGridlines?, printHeadings?, printArea?, printTitles?, header?, footer?, rowBreaks?, colBreaks?}` — at least one property, only works on imported xlsx files, written on save:

- `orientation`: "portrait" | "landscape"
- `paperSize`: OOXML paper code (1=Letter, 8=A3, 9=A4, 11=A5)
- `scale`: print scaling 10–400(%); **mutually exclusive** with fitToWidth/fitToHeight (fit means "fit to N pages wide/tall", 0=automatic)
- `margins`: "normal" | "wide" | "narrow"
- `printGridlines` / `printHeadings`: print gridlines / row-column headings
- `printArea`: "A1:H40" sets the print area, null clears it
- `printTitles`: "1:1" repeats those rows at the top of every printed page, null clears
- `header` / `footer`: `{left?, center?, right?}` printed text; Excel codes work (&P page, &N pages, &D date, &F file name, &A sheet name); null clears
- `rowBreaks` / `colBreaks`: 1-based row/column numbers after which a new page starts; the list replaces the manual breaks, [] clears them
- Settings are only written into the file (take effect when printing); the canvas does not show pagination.
