# Formatting guide (formatting)

## Operation definition

`{op:"formatRange", sheetId, range:"A1:C1", format:{…}}` — format needs at least one field; a field value of **null clears that property**:

- `bold` / `italic` / `underline` / `strikethrough`: boolean or null
- `underlineStyle`: "single" | "double" — sets the underline in that style (not with underline false or null)
- `fontFamily`: font name (e.g. "Calibri", "微软雅黑") or null
- `fontSize`: point size (1–409) or null
- `fontColor` / `fillColor`: 6-digit hex ("#RRGGBB") or null
- `fill`: {gradient:{angle?, stops:[{position:0..1, color}, …]}} — a gradient fill, only when the user asks for one; angle 0 = left to right, 90 = top to bottom; wins over fillColor
- `numberFormat`: Excel format string (e.g. "0.00%", "#,##0.00", "yyyy-mm-dd") or null (restores General)
- `horizontalAlign`: "left" | "center" | "right" | "justify" | "distributed" or null
- `justifyLastLine`: boolean, Excel's "Justify distributed"; only together with `horizontalAlign: "distributed"`
- `verticalAlign`: "top" | "center" | "bottom" | "distributed" or null
- `wrapText`: boolean or null (word wrap)
- `textRotation`: integer from -90 to 90 (positive = counterclockwise) or "vertical" (stacked vertical text) or null
- `indent`: indent level 0–250 (0 clears), rendered on screen as left padding and written into the file
- `border`: {type:"all"|"outline"|"top"|"bottom"|"left"|"right"|"none", color?:"#RRGGBB", style?:"thin"|"medium"|"thick"|"double"|"hair"|"dashed"|"dotted"} — "all" gives every cell in the range all four edges; "top"/"bottom"/"left"/"right" draw that edge of the whole range only (bottom: below its last row); "outline" draws only the range's outer edges (a box); "none" clears all borders; style defaults to thin (Excel's Thick Box Border is outline + medium)
- `locked` / `hidden`: boolean, the cell's protection (Format Cells › Protection): unlocked cells stay editable and hidden cells hide their formula once the sheet is protected (`protectSheet`)

One operation per range (range-level, up to 200,000 cells — formatting a whole data column of a large file is fine); when you need to "reuse the format from somewhere", read the current state with read_formats first.

## Number formats

- Percentages: generally `0.0%`/`0.00%`; share columns (summing to 100%) at least `0.000%`
- Large numbers: `#,##0`; keep decimal places consistent within a column
- Dates: `yyyy-mm-dd`

### Currency must be locale-locked (critical, most common mistake)

**Never use bare `$#,##0.00`** — Chinese-locale Excel remaps a bare `$` to `¥`, making a USD table display CNY symbols. Always force the currency symbol with a bracketed locale prefix:

- USD: `[$$-409]#,##0.00` (or integer `[$$-409]#,##0`)
- CNY: `[$¥-804]#,##0.00`
- EUR: `[$€-x-euro2]#,##0.00`
- GBP: `[$£-809]#,##0.00`

At thousand/million scale, decimals are usually 0 (`[$$-409]#,##0`) and the unit is noted in the header (e.g. "Amount (thousands)").

### Negatives and zeros (mandatory for financial tables)

- Negatives in red parentheses: `[$$-409]#,##0;[Red]([$$-409]#,##0)`
- Zero displayed as a dash (distinguishes "0" from "blank = missing data"): `[$$-409]#,##0;[Red]([$$-409]#,##0);"-"`
- Three-section format string semantics: `positive;negative;zero`; plain-number version: `#,##0;[Red](#,##0);"-"`

> The full spec for financial statements/accounting tables (hierarchy, total rows, GAAP order, palette) is in the `financial-formatting` guide.

## Table style rules (when the user has no explicit styling requirements)

- **Headers are mandatory**: no data grid may be a bare matrix of numbers — column headers (dimension/period/metric names) are required, and cross-tabs also need row headers. Headers bold + light fill (e.g. #F2F2F2 or #D6E4F0).
- **Alignment**: numbers right-aligned, text left-aligned, dates centered or left-aligned; strictly consistent within a column and within a table.
- **Restrained font sizes**: one size for body text; section titles at most one step larger; never mix multiple font sizes within one table body.
- **Total/subtotal rows**: highlight with bold or a light fill; don't over-decorate.
- **Color accessibility**: keep high contrast between text and background; avoid harsh high-saturation palettes except to emphasize key values.
- **Financial model conventions** (when the user is building a financial model or asks for professional formatting): hard-coded inputs in blue #0000FF, formula calculations in black, cross-sheet references in green #008000.
- **Styling failures never block**: if a format-class operation is rejected, prioritize delivering correct data; do not retry styling repeatedly.

## Cell styles

`{op:"applyCellStyle", sheetId, range, style}` — Home › Cell Styles: applies one of the gallery's built-in named styles as its format patches (same pipeline as formatRange). style: `good` `bad` `neutral` (status fills), `input` `output` `calculation` (model inputs/results, boxed), `warning-text`, `title` `heading-1` `heading-2` `total` (report hierarchy), `accent1-20` `accent1-40` `accent1` (accent fills). Later formatRange ops in the batch refine it.

## Workbook theme

`{op:"setTheme", theme?, colors?, fonts?}` — Page Layout › Themes: `theme` applies a preset's colors and fonts; `colors` / `fonts` apply a Theme Colors or Theme Fonts scheme on its own (and override the preset's). Theme and color ids: `office` `ember` `indigo` `forest` `cream` `rose` `graphite` `midnight`; font ids: `office` `arial` `georgia` `candara` `segoe` `trebuchet`. Cells formatted with theme colors (`accent1`, `dk2-25%`, …) or the theme fonts change with it; explicit #RRGGBB colors do not. Workbook-level, layout-class; a file without a theme part refuses it.
