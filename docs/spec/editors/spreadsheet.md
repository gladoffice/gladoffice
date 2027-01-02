<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Spreadsheet (Sheets)

Part of [editors.md](../editors.md).

## Spreadsheet (Sheets, `.xlsx`)

- **Now:** GenOffice Sheets, a React island. Univer runs on the Rust XLSX engine,
  compiled to WebAssembly in a worker.
- **Engine (2026-10-12):** the Rust engine (`apps/sheets/native/xlsx-engine`) has one
  build, WebAssembly (`packages/xlsx-wasm`), used by the browser, the desktop webview
  and the CLI; the native sidecar is gone. A workbook is capped at 128 MiB compressed,
  256 MiB decoded in total. The 64 MiB limit guards materialized XML buffers;
  larger worksheet parts are read and patched through bounded streams.
  A shared string longer than Excel's cell limit (32,767 characters, counted in UTF-16
  units) is cut to that limit when it is read, with its rich runs cut to the same total,
  as Excel keeps no more in a cell. The cells that name one shared string share its text
  and runs (one copy, not one per cell), so 150,000 cells naming one 32,767-character
  string no longer exhaust the worker's memory. A range read hands those cells one JS
  string and one runs array, and the worker sends a text of 256 or more characters in one
  box all its cells name (a message's structured clone writes an object once but a string
  once per mention), so the text reaches the page once. Text before a string's first run
  counts as an unformatted run, each run's escapes decode in that run, and a run without text
  (empty, or emptied by the cut) is dropped, so the runs always spell the cell's value.
  A CSV field is kept whole, never cut: a CSV saved in place writes every cell back, and
  an untouched cell must not lose text. Where it becomes an `.xlsx`, whose cells hold no
  more, the repair that ends every save cuts it at 32,767 characters (architecture.md, Office
  compatibility on save); the app says so until a save that said it is written, the
  CLI warns `cell_text_cut`. A CSV's recovery copy is such an `.xlsx` and is cut as well: the
  first one says so, and that a save keeps the whole text.
  An edited cell saves the cut text it shows.
  Acceptance (Rust): `oversized_shared_strings_are_cut_to_excels_cell_limit`,
  `cells_naming_one_shared_string_share_its_text_and_runs`,
  `shared_string_runs_spell_the_cell_value`,
  `a_csv_field_past_excels_cell_limit_is_kept_whole`; (unit)
  `a cell with more runs than a call takes arguments still sizes its row`,
  `a long text many cells share crosses to the page once`
  (`packages/xlsx-wasm/tests/host.test.ts`),
  `a large range of one long shared string reads within a memory and time bound`
  (`apps/sheets/tests/shared-string-range.test.ts`).
  The decompression-bomb check (every part's real decoded length) runs once, when the
  workbook is opened; the save path's archive commands then read only the central
  directory and the parts they ask for, and the first part read brings along the small
  XML parts the planner reads next. The open session's copy of the bytes also feeds
  recalculation. The CLI supplies the default stylesheet for calculation alone when a file
  has none (`sheet read computes formulas without a styles part`). IronCalc's importer panics
  on some non-Excel styles (a missing required section, a colour index outside its table) and on empty comment runs; the
  engine refuses those workbooks before importing them, so recalculation fails softly
  and the grid keeps the file's cached values. Any other IronCalc panic aborts the
  worker (WebAssembly cannot unwind): the client reports a fatal error, and the editor
  reopens the workbook and reapplies its edits. Acceptance (Rust):
  `styles_without_cell_styles_are_refused`,
  `colors_outside_the_importers_tables_are_refused`, `empty_comment_runs_are_refused`,
  `browser_rejects_underdeclared_decompression_and_empty_archives`; (unit,
  `apps/sheets/tests/sidecar-session-recovery.test.ts`) `reopens the workbook after a crash
and reapplies its edits`; (unit, `apps/sheets/tests/archive-source.test.ts`) `the first
part read brings the small parts along`, `whole-part reads above the engine's allocation limit are refused`.
- Only the workbook's own properties select the date system for input, display, copy and
  export. Acceptance: `CSV keeps 1904 dates through an extension and an edit`,
  `a typed US date counts from 1904 in a 1904 workbook`.
- **Excel dates:** Workbook `date1904` applies to date-producing functions and date
  components in live and sidecar recalculation. Negative durations and rounded zero display in
  1904 mode. In the 1900 system serials 0 and 60 display as January 0 and February 29,
  and weekdays follow the serial. `YEARFRAC` drops time components. Through the first
  anniversary basis 1 uses 365 or 366 days. Longer spans use the mean length of all
  years touched.
  Acceptance: `workbook_date_system`, `excel_serial_dates`,
  `nested_date_systems_restore_the_callers_epoch`, `convertToValues freezes YEAR in a 1904 workbook`,
  `early Excel dates in live formulas`, `uses the recalculated year after a date edit`,
  `yearfrac_matches_excel_cached_whole_days`, `live date formulas use the
workbook epoch`, `YEARFRAC truncates times and uses actual/actual`, `1904 formula
durations display negatives and rounded zero`.
- **Limits (2026-12-24):** a workbook can always be saved. The save request holds shapes and
  Excel's own limits, never a count of changes: it is the app's own data for its own worker.
  Row heights, hidden rows, merges, links and names each take one pass over their part, so
  thousands of them save in seconds; what is left to bound is the page's memory.
  Excel's limits are held where an edit is recorded (`apps/sheets/src/renderer/excel-limits.ts`,
  over `@gladoffice/xlsx-gateway/glad/excel-limits`), so the grid shows what is saved:
  - A sheet name has at most 31 characters, none of `\ / ? * [ ] :`, no apostrophe at an end,
    and is not `History`, which Excel keeps. A name is corrected and numbered, and a rename
    says the name it became; a copy that would pass 31 is numbered after its sheet, cut to
    make room. Ops refuse such a name.
  - Row height 0 and column width 0 hide the lines and leave the selection as it was. A height
    stops at 409.5 points, a width at 255 characters.
  - A cell's text is cut at 32,767 characters, as Excel does when pasting, and a message says
    so: a refusal would lose the typed text or the whole paste, while Undo and the source
    still hold the rest. Formats inside a cut text go. Undo gives back what was there uncut, a
    CSV field past the limit too. Ops and the CLI refuse it with the cell, as an agent can send
    another; where a replace makes a text too long, the op's answer says it was cut.
  - A formula over 8,192 characters or too expensive to calculate cancels the whole edit with
    one message, including a paste, fill, Ctrl+Enter, Replace All or assistant write. Whole-column
    costs use current sheet names and sizes, including new sheets and copies. The grid,
    journal, saved file and Undo history stay as they were. Plain text pasted into a Text
    cell stays literal even when it begins with `=`, so formula limits do not apply.
    The formula check skips cell formatting (`checks all pasted formulas without reading cell styles`).
    A header or footer whose parts pass 255 together (with `&L`, `&C`, `&R`) is refused
    because cutting it would change its meaning.
  - Quoted text over 255 characters in a formula, a defined name or a conditional format is
    written as pieces joined with `&`; one in an array constant, which takes no `&`, stays
    whole. A formula or a name its pieces take past 8,192 is not entered.
  - Copies of a cell's text elsewhere are cut by the save request's own schema, the one table
    of these lengths: 255 for a chart's title, axis titles and series names and for a
    PivotTable's fields, label filters and value names; 1,024 for a chart category. A
    PivotTable's items stay whole, as its records find them by their text, and a field with one
    over 255 says `longText`. A text the person wrote there (a text box or a note, 32,767) is
    refused past its limit, never cut.

  A save the check refuses all the same says at which sheet and cell in a sentence. A recovery
  copy is then written without that part (not when it is a row, column or sheet operation, on
  which the rest depends) and says once where it is; a save by the person never takes such a
  copy.
  Acceptance (`apps/sheets/tests/excel-limits.test.ts`): `a copy of a sheet with a 25-character
name fits 31 and the workbook saves`, `row height 0 and column width 0 hide, as in Excel, and
Undo shows them again`, `a text over 32,767 characters is cut and said, and Undo takes the edit
back`, `Undo gives back the whole text of a CSV cell past the limit, and it is saved whole`,
  `any sequence of grid operations gives a request the save takes`;
  (`apps/sheets/tests/refused-formulas.test.ts`) `Fill Down keeps the whole row when a shifted
formula exceeds 8,192 characters`, `a refused paste leaves the grid, Undo and saved file untouched`,
  `a costly formula pasted into a Text cell stays literal`, `Replace All refuses every sheet together`;
  (`apps/sheets/tests/excel-limits.test.ts`) `a refused formula leaves the other writes of an assistant plan untouched`;
  (`apps/sheets/tests/save-request-schema.test.ts`) `takes any number of changes, and rows and
columns only at Excel's limits`, `cuts a PivotTable's captions at 255 characters, never
half a character, and keeps its items whole`; (`apps/sheets/tests/save-refused.test.ts`) `says the sheet
and the cell in a sentence, never the check's own words`, `a recovery copy is written without
the part at fault and says once where it is`; (`apps/sheets/tests/bridge-engine.test.ts`) `a CSV
text over 32,767 characters is cut and said once when it becomes an .xlsx`;
  (`packages/xlsx-gateway/tests/batched-ops.test.ts`,
  `packages/xlsx-gateway/tests/excel-limits.test.ts`);
  (`packages/xlsx-gateway/tests/pivot-relayout-roundtrip.test.ts`) `items over 255 characters stay whole
and apart, and the cache says it holds long text`; (browser,
  `e2e/web/sheets-duplicate-filtered.spec.ts`) `a duplicated sheet with a 25-character name saves
and opens again`.

- **Merging cells (decision 2026-12-24):** Merge & Center, Merge Across and Merge Cells keep the
  first value of each merged range, in its corner, and clear the others, as Excel does. When a
  command clears at least one filled cell (a value or a formula; an empty text and a format are
  none), one notice says how many and that Undo brings them back, or that the change is too large
  to undo. There is no dialog, and no notice when nothing is lost, on Undo or on Redo. Every way
  in merges through `mergeRange` (`apps/sheets/src/renderer/workbook-ops.ts`), which counts the
  filled cells before and after, so a refused merge says nothing. In a workbook that streams, only
  the cells loaded so far are counted. The assistant's result: sheets-agent.md, Edits and undo.
  Acceptance (`apps/sheets/tests/merge-notice.test.ts`): `merge:center says once how many cells it
cleared, and Undo brings them back` (also `merge:cells`), `Merge Across counts the cells of all its
rows in one notice`, `one cleared cell is said in the singular, and a formula counts whatever it
shows`, `merge:center says nothing when no value is lost` (also `cells`, `across`), `a merge that is
refused says nothing about cleared cells`, `a merge too large for the undo history does not promise
Undo`.

- **Closing a workbook (2026-12-15):** the editor disposes Univer through one helper
  (`disposeUniver`, `apps/sheets/src/renderer/univer-dispose.ts`, which the Sheets tests
  use too). A workbook closed within a second of a formula calculation starting raised an
  uncaught "Locale not initialized" in the console, because Univer's calculation trigger
  leaves its progress-label timer pending after dispose; the helper switches that label
  off for the instance first. Acceptance (`apps/sheets/tests/univer-dispose.test.ts`):
  `leaves no timer behind that throws once Univer is disposed`, `disposes a Univer without
the formula plugin`, `Univer's own dispose still leaves the progress timer that throws`.
- **Formula results the corpus checks (2026-11-24, found by the value-fidelity harness,
  `tools/sheets-fidelity`; extended 2026-11-25):** in live recalculation (Univer), with the
  editor's patches (`apps/sheets/src/renderer/formula-functions.ts`, `formula-excel-fixes.ts`,
  `formula-extra-functions.ts`, `formula-3d-reference.ts`; the harness installs the same ones)
  - Both engines reject non-boolean text supplied directly to AND and OR and ignore text in
    cells (`logical_text_arguments`). IronCalc does the same for XOR. Numeric text supplied
    directly counts in deviation and variance functions (`numeric_text_arguments`).
    IronCalc holds array criteria (`array_criteria_are_held`). SUBTOTAL skips hidden data
    rows in active sheet filters and the 100 series skips all hidden rows
    (`sheet_filter_subtotals`). Negative OFFSET dimensions include the starting cell and
    extend up or left. Zero gives #REF! (`signed_offset_dimensions`). Export and move preserve
    operator grouping (`operator_round_trip`, `moving_a_comparison`, `saved_comparison`).
  - Both engines size SUMIF and AVERAGEIF from the criteria, require equal shapes for IFS aggregates,
    round decimal halves away from zero, collapse only ASCII spaces in TRIM, use Windows-1252 for CHAR
    and CODE, reject text month offsets and preserve deleted reference errors.
    Editing a cell in the extended range updates the result. Both engines use the same decimal
    rounding for FIXED and DOLLAR. They default to two places, round left of the point
    for negative places and return #VALUE! above 127. FIXED can omit grouping commas.
    In en-US, DOLLAR writes negative amounts as ($1,234.50). Shared cases in
    `packages/sheets-core/tests/fixed-dollar.json` (`fixed_and_dollar`). Acceptance in both engines:
    `single_criteria_extend_from_first_cell`, `multiple_criteria_require_equal_shapes`,
    `round_decimal_halves_away_from_zero`, `trim_collapses_ascii_spaces_only`,
    `windows_characters_and_unicode`, `month_offsets_reject_text_before_date_bounds`,
    `sum_propagates_deleted_endpoints`.
  - Shared cases in `packages/sheets-core/tests/everyday-excel.json` (`everyday_excel`) cover
    REPLACE, PROPER, CLEAN, NUMBERVALUE, ADDRESS, ENCODEURL, AREAS, linear XMATCH,
    PERCENTILE.EXC, QUARTILE.EXC, PERCENTRANK.EXC, TRIMMEAN, PERMUT, PERMUTATIONA,
    MULTINOMIAL, PROB, SERIESSUM, FVSCHEDULE and MDETERM, and EDATE at the end of a month
    (31 January plus one month is 28 February), the wildcards `?`, `*` and `~` of SEARCH and
    temperatures in CONVERT, which are not rounded. PROPER(TRUE) returns "True",
    out-of-sheet ADDRESS coordinates give #VALUE! and PERMUTATIONA(0,2) gives #NUM!.
    The headless engine by itself holds unions in AREAS (Reference operators below), binary searches and lookup vectors with blanks or errors in XMATCH,
    fractional MULTINOMIAL arguments and ranges in scalar positions even under IFERROR (`everyday_excel_held`).
  - ASC, DBCS, LENB, LEFTB, RIGHTB, MIDB, REPLACEB, FINDB and SEARCHB answer alike in both engines,
    a letter past U+00FF as two bytes (`packages/sheets-core/tests/east-asian-text.json`,
    `east_asian_text`). The headless engine holds what the grid may answer otherwise than Excel
    (`east_asian_text_held`): a count that ends inside a letter, a start behind full-width letters,
    katakana in ASC and DBCS. It also holds NUMBERSTRING, whose numerals follow the language of
    the Excel that wrote the file, and PHONETIC.
  - JIS is DBCS under its Japanese name and, as [Microsoft's page](https://support.microsoft.com/en-us/excel/functions/jis-function)
    shows, also makes half-width katakana full-width (`JIS("ｴｸｾﾙ")` is `エクセル`), a letter and its voice
    mark as one (`east_asian_text`). The headless engine holds JIS of quotation marks, `` ` ``, `\` and `~`,
    for which the page names no result.
  - VALUE takes ["any of the constant number, date, or time formats recognized by Microsoft
    Excel"](https://support.microsoft.com/en-us/excel/functions/value-function), and
    [DATEVALUE](https://support.microsoft.com/en-us/excel/datevalue-function) depends on the computer's
    date settings. So both read what typing reads (Typed values and CSV files below): full-width
    digits and marks in every region (`east_asian_text`), and a date in Chinese, Japanese or Korean words
    in the regions that write it so (`DATEVALUE and VALUE read a date in the region's words`). The headless engine
    does not know the region and holds such a date (`east_asian_text_held`).
  - DATESTRING stays #NAME? in both engines: Microsoft documents no result for it.
  - In live recalculation ROWS and COLUMNS count every line of a whole column or row, SUMPRODUCT of
    areas of different shapes is #VALUE!, and VALUE reads `(5)` as -5 (`whole columns, unequal areas
and numbers in brackets count as in Excel`). The headless engine has not been compared on these.
  - `bonds_excel` checks DISC, INTRATE, RECEIVED, PRICEDISC, PRICEMAT, YIELDDISC,
    YIELDMAT, ACCRINTM, ACCRINT, COUPDAYBS, COUPDAYS, COUPDAYSNC, COUPNCD, COUPNUM,
    COUPPCD, PRICE, YIELD, DURATION, MDURATION and VDB against
    `packages/sheets-core/tests/bonds-excel.json`. The headless engine uses YEARFRAC
    and DAYS360 for the five bases. YIELD returns #NUM! after 100 unsuccessful Newton steps
    (`bonds_limits`). The [DISC example](https://support.microsoft.com/en-us/excel/functions/disc-function)
    prints 0.001038, but the stated dates and formula give 0.000686 to six places.
    Coupons counted back from a month-end maturity stay at month-end in both date systems.
    For February 29, 2024 the preceding semiannual coupon falls on August 31, 2023.
    VDB handles partial periods and switches to straight-line depreciation unless disabled
    (`bonds_vdb_long_life`). It leaves fractional lifetimes and salvage above cost uncomputed.
  - Sheets computes unions (`sum_union_reads_both_areas`). The headless engine leaves
    the file's value in place (`sum_union_keeps_cached_value`).
  - Criteria and lookup functions preserve a deleted range as `#REF!`. Errors within a range
    follow the usual cell rules. Acceptance: `criteria and lookups distinguish a deleted range from an error in a cell`.
  - `TEXT` formats with the grid's own formatter (`formatCellValue` of
    `@gladoffice/sheets-core/number-format`), in the workbook's date system and with spaces
    where the grid lays out padding, whether the format is a literal or a cell: in a 1904
    workbook 17816.6 under `d-m-y` is `11-10-52`, not 1900's `10-10-48`; time-only and
    elapsed patterns keep the serial's magnitude. The grid and `TEXT` carry rounded seconds
    across midnight before choosing the day and AM/PM. Plain decimal and percent formats
    keep the minus sign whenever the rounded digits are nonzero. A logical value is formatted as the text
    `TRUE` or `FALSE`, so a text section applies (`TEXT(TRUE, ";;;-@-")` is `-TRUE-`); an
    empty format gives empty text. The formatter shows Excel's one-letter `a/p` (`A/P`)
    marker on a 12-hour clock (`hh:mm:ss a/p` of 14:35:27 is `02:35:27 p`), in the grid too.
    A lowercase `e+` or `e-` in a number pattern is the exponent, shown in lowercase
    (`TEXT(3.14159, "#,##0.00e+00")` is `3.14e+00`; numfmt reads the `e` as an era year), while
    `e-m-d` stays a date. A comma before the decimal point divides by a thousand as one at the end
    does (`#,.#,` of 1234567 is `1.2`), in the grid too; every percent sign
    multiplies (`0%%` of 0.5 is `5000%%`), and a fraction that rounds to one is carried into the
    integer (`# ??/??` of 2.96 is `2 24/25`; `patches/numfmt@3.2.6.patch`).
    Currency (`$#,##0.00`) and formats with sections (`#,##0.00;(#,##0.00)`,
    `0.00%;[Red](0.00%)`) round decimal ties away from zero in the original section.
    A currency fraction or exponent uses the original value.
    Rare formats follow the results Excel for Mac saved in the corpus (2026-12-26, the numfmt patch,
    in the grid too):
    a fraction that is not shown leaves spaces for its whole width when one of its codes is `?`, and
    nothing when they are `#` or `0`; a `0` in the numerator always shows it (`#:0/#` of 0 is
    `0/1`), one in the integer keeps the integer (`0 #/#` of 0.75 is `0 3/4`), and a denominator of
    zeros is padded before its digits (`# 00/00` of 2.5 is `2 01/02`; NumberFormatTests.xlsx).
    Beside an exponent `%` and a comma do not scale (`#%E+#` of 123456 is `1%E+5`), and zero
    fills a mantissa without a `0` with zeros (`##.#E+0` is `00.E+0`;
    NumberFormatApproxTests.xlsx). After `[h]` a plain `h` is the elapsed hours again, and `s` after
    `[s]` the seconds, without a second sign (ElapsedFormatTests.xlsx). Text between the digits
    does not stop the grouping (`0,## ## ##` of 1234567890 is `1,234,56 7,8 90`), and `TEXT` of a
    code numfmt cannot read, such as one with an open quote, is `#VALUE!` (test.xlsx, ed20d4741c89).
    Acceptance (`packages/sheets-core/tests/display-text.test.ts`):
    `matches Excel on the shared case table`,
    `TEXT shows a quoted h, m or s as text, never as an elapsed time` (natively
    `quoted_units_are_text_never_an_elapsed_time`, `sheets_text.rs`),
    `TEXT has no text for a code that is no format`,
    `TEXT keeps the whole part in a fraction without an integer, and a tie before a percent sign`,
    `an elapsed unit alone or repeated takes no days of the 1904 epoch`,
    `TEXT pads the denominator before its digits and keeps the shown zero of a fraction`,
    `TEXT carries rounded seconds into the next day and its AM marker`,
    `TEXT keeps the sign of a tiny percentage until it rounds to zero`,
    `TEXT rounds currency and signed sections without switching to the zero section`,
    `TEXT keeps fractional and scientific currency prices`.
    Acceptance (`packages/sheets-core/tests/number-format.test.ts`):
    `reads a comma before the decimal point as thousands`,
    `scales by every percent sign, and by thousands beside them`,
    `carries a fraction that rounds to one into the integer before it`,
    `reads a lowercase e+ or e- as an exponent in a number pattern (NumberFormatTests.xlsx)`.
  - `WEEKNUM(date, 21)` and `ISOWEEKNUM` are the ISO 8601 week (Monday weeks, week 1 holds
    4 January): 2016-01-04 is week 1, 2015-12-28 week 53 (Univer counted up to 54). Before
    March 1900 the weekday runs on the serial, as in Excel: `ISOWEEKNUM(1)` (a Sunday there) is 52. Acceptance: `ISOWEEKNUM counts weekdays on the serial before March 1900, as Excel does`.
  - `WORKDAY.INTL` reads a start date and a day count given as cells (Univer read the
    reference itself and counted from day 0: `WORKDAY.INTL(F44,24)` of 2014-03-11 is
    41743, not 33). Both INTL functions use Saturday and Sunday for an omitted weekend
    before holidays (`INTL workdays default an empty weekend before holidays`).
  - Small chi-square and normal probabilities retain their significant digits
    (`chi-square and normal tails keep small Excel probabilities`).
  - Relative axes in defined names move from A1 to each formula cell, wrapping at
    Excel's sheet edges for both calculation and dependencies
    (`relative names follow inputs, fills and name edits`). The name dialog shows and takes
    them as the active cell reads them, as Excel does (`the name dialog shows and takes a
relative reference as the active cell reads it`).
  - The distributions built on the regularized incomplete beta function (`BETA.DIST`,
    `BETA.INV`, `F.DIST`, `F.DIST.RT`, `F.INV`, `F.INV.RT`, `T.DIST`, `T.DIST.RT`,
    `T.DIST.2T`, `T.INV`, `T.INV.2T`, `CONFIDENCE.T` and the legacy `BETADIST`, `BETAINV`,
    `FDIST`, `FINV`, `TDIST`, `TINV`) agree with Excel to about 1e-15 relative; Univer's
    stopped at 1e-8, so `ROUND(…,12)` of them differed (functions-excel-2010.xlsx). Univer
    still checks the arguments and answers every error.
  - `ROUND`, `ROUNDUP` and `ROUNDDOWN` round the number read to 15 significant digits
    (half away from zero, away from zero, toward zero): `ROUND(2.675,2)` is 2.68,
    `ROUNDUP(0.1+0.2,15)` is 0.3, and `ROUND(939.01382419233744,12)` is
    939.013824192337 (Univer's epsilon carried it to …338).
  - `VAR.S`, `VAR`, `STDEV.S` and `STDEV` of fewer than two numbers are `#DIV/0!`, also
    when the references hold no number at all (Univer answered 0 there:
    `VAR.S($I$3)` of a text cell).
  - `AGGREGATE` skips hidden rows for the options that say so (1, 3, 5, 7; the editor loads
    a hidden row as hidden), nested `SUBTOTAL`/`AGGREGATE` for 0 to 3, and errors for 2, 3,
    6 and 7, also in function 3 (`COUNTA`, which counted error cells).
  - `CEILING.MATH`, `FLOOR.MATH`, `CEILING.PRECISE`, `FLOOR.PRECISE` and `ISO.CEILING` (which
    Univer lacked; `CEILING.PRECISE`'s rule) round to a multiple of |significance| whose count
    Excel reads to 15 significant digits: `CEILING.MATH(0.1, 0.0999999999999996)` is one
    multiple, 0.0999999999999996, not two. A negative number rounds toward zero, or away
    from it with a non-zero mode (`CEILING.MATH`) / toward −∞ unless the mode is non-zero
    (`FLOOR.MATH`).
  - `MINIFS` and `MAXIFS` stored as `_xlfn.MINIFS` are computed: such a file names a
    function Excel 2019 and 365 know; a `#NAME?` cached by an older Excel (tdf167019.xlsx,
    Excel 16.0300) is what that version showed, not today's Excel.
  - `FORMULATEXT` of a cell the editor shows at its cached value (an array master, a
    function Univer lacks) answers the file's formula, from the formula index the formula
    bar reads (`indexedFormulaText`); Univer answered `#N/A`.
  - A reference past the sheet's grid (Univer sizes a sheet to its data, at least A1:Z1000)
    reads an empty cell, as anywhere in Excel's 1,048,576 × 16,384 cells: `=AB1+1` on a
    26-column sheet is 1 (Univer answered `#NAME?`). The reference of a filled formula pasted so
    near the first row or column that it leaves the sheet is `#REF!`, as its text says and as when
    the file is opened again (`apps/sheets/tests/shared-formula-live.test.ts`:
    `a filled formula pasted where its reference leaves the sheet is #REF!`).
  - a 3D reference used as a function argument, `SUM(Sheet1:Sheet4!C1)` or
    `SUM('Jan:Mar'!A1:B2)`, reads that cell or range on every sheet from the first named
    to the last in tab order (Univer read only the first sheet). The formula text, the
    formula bar and the file keep the 3D form; only the engine reads the expansion. One the
    file has a value for is held (Held values below). A 3D
    reference anywhere else (`=Sheet1:Sheet3!A1`, `SUM(Sheet1:Sheet3!A1*2)`) is left to
    the engine, as Excel answers `#VALUE!` there. A union argument of a function that
    reads all its references alike (`SUM`, `COUNT`, `AVERAGE`, `MIN`, `MAX`, `PRODUCT`,
    `SUMSQ`, the deviations and variances…), `SUM((B2:B3,C4:C5))`, reads as its parts the
    same way, nested unions and reference-returning calls (`INDEX`, `OFFSET`, `INDIRECT`,
    `IF`, `CHOOSE`, `IFS`, `SWITCH`, `XLOOKUP`) included; a union with any other part
    (`COUNT((F25, F26%))`) or of any other function (`RANK`) is left to the engine.
  - **Reference operators** (2027-01-01). A space between two references is the cells they share,
    `SUM(H1:H3 A2:J2)`, and `#NULL!` where they share none; `AREAS((A1:B2,D4))` is 2. Neither
    engine reads them, so each gets the formula with the result in place
    (`packages/xlsx-gateway/src/glad/reference-operators.ts`): `SUM(H2)`, and `AREAS(A1:B2)+AREAS(D4)`.
    The cell, the formula bar and the file keep the person's text. A space beside an operator, a
    comma or a bracket, in a text, a sheet name or a table's column says nothing and stays, and so
    does one between a name and a bracket (`SUM (A1)`, a call).
    - Sheets asks a function of its own, `CROSS.REF`, where the text does not tell the cells: a name,
      a table, `OFFSET`, a sheet beside none, and a fixed end beside one that moves
      (`$B$2:$M$13 B:B`), as the cells that share a filled formula share its parsed form too. Such a
      formula depends on all of both references, so in a cell of one of them it is a circle.
      References on two sheets are `#VALUE!` (not compared with Excel).
    - The CLI and the MCP server write out names of fixed cells too. A table, a function, a name
      without `$` or a second sheet beside the space is left to Excel: no value. To find the
      formulas of a file they list all of them when it is first calculated (some 60 ms to read
      100,000 formulas, after about a second to list them, of four for the whole).
    - A union beside the space (`(A1,B2) A1:B9`) is left to Excel by both, and so is either
      operator in a workbook over 50,000 cells that the headless engine calculates in the editor.
    - Of 9,985 workbooks of the corpus four have the space and two `AREAS` of a union, all of them
      test files.
    - Acceptance (unit, `packages/xlsx-gateway/tests/reference-operators.test.ts`): `two references
with a space between them are the cells they share`, `a space that says nothing stays, and so does
what the text does not tell`, `AREAS of a union counts each part`, `a formula read for other cells
too is left where a fixed end meets one that moves`, `names for fixed cells cross as their cells for
the headless engine`; (`apps/sheets/tests/crossing-references.test.ts`) `the cells two references
share are computed, follow an edit and keep their formula`, `names of whole lines follow rows and
columns put in and taken out`, `filled formulas share cells by their own
row, also where one end is fixed`; (`packages/cli/tests/xlsx-recalculation.test.ts`) `the cells two
references share and the areas of a union are computed`, `convertToValues takes the results of
functions that need arguments`.
  - Functions Univer lacks, computed here: `GETPIVOTDATA` from the file's PivotTable (the
    definition's row and column lines say which output cell holds the data field for the
    field/item pairs, matched without regard to case; no pair is the grand total; a field,
    item or data field the table does not show is `#REF!`); `INFO` for "directory" (the
    file's folder), "numfile" (the sheets), "origin" (`$A:$A$1`), "recalc" (`Automatic` or
    `Manual`), "release" (`16.0`) and "system" (`pcdos`, `mac` on a Mac), `#N/A` for the
    memory types Excel retired and for "osversion"; `GROUPBY(row_fields, values, function,
[field_headers], [total_depth], [sort_order], [filter_array])` with the function given
    by name (`_xleta.SUM` in the file): one row per distinct key, keys ascending (sort order
    −1 descending), a `Total` row unless total depth is 0 (at the top when negative), the
    header row detected when field headers is omitted (text over a number); `SUM`,
    `AVERAGE`, `COUNT`, `COUNTA`, `MAX`, `MIN`, `PRODUCT`, `MEDIAN`, `STDEV.S`, `STDEV.P`,
    `VAR.S`, `VAR.P`, `PERCENTOF`, `CONCAT`, `ARRAYTOTEXT`.
  - Functions whose value comes from outside the workbook are never computed, by design:
    `CUBEVALUE`, `CUBEMEMBER`, `CUBEMEMBERPROPERTY`, `CUBESET`, `CUBESETCOUNT`,
    `CUBERANKEDMEMBER`, `CUBEKPIMEMBER` (an OLAP connection), `WEBSERVICE` (the network: no
    third-party request is ever made) and `RTD` (a COM server). A formula that calls one
    shows the file's value, an error value included (Excel without the connection shows its
    last value), on open and through every later edit and recalculation, Univer's and the
    overlay's alike; dependents compute from it. A save leaves it that value as it does any
    held one (Held values below). With no value in the file it answers
    Excel's error for a missing source: `#N/A`, `#VALUE!` for `WEBSERVICE`.

  Acceptance (unit, `apps/sheets/tests/text-function.test.ts`):
  `TEXT formats calendar dates in the workbook epoch`,
  `TEXT formats logical values as TRUE and FALSE text`;
  (`packages/sheets-core/tests/number-format.test.ts`):
  `shows the one-letter a/p marker on a 12-hour clock (DateFormatTests.xlsx)`;
  (`apps/sheets/tests/formula-excel-functions.test.ts`):
  `TEXT formats with the grid formatter in the workbook epoch`,
  `WEEKNUM with return type 21 is the ISO week`,
  `WORKDAY.INTL reads a start date given as a cell`,
  `ROUND, ROUNDUP and ROUNDDOWN read the number to 15 significant digits`,
  `a sample variance or deviation of fewer than two numbers is #DIV/0!`,
  `AGGREGATE COUNTA skips error values when the option ignores them`,
  `AGGREGATE skips hidden rows and nested subtotals as its option says`,
  `rounding reads the quotient to 15 significant digits`,
  `CEILING.MATH, FLOOR.MATH and ISO.CEILING match Excel`,
  `FORMULATEXT of a cell kept at its cached value answers the file formula`,
  `a reference past the sheet grid reads an empty cell`,
  `GETPIVOTDATA reads the PivotTable value for the data field and items`,
  `INFO answers the types that mean something offline`,
  `CUBE functions, WEBSERVICE and RTD answer the error Excel gives for a missing source`,
  `GROUPBY groups the rows, totals them and reads the function by name`,
  `groupBy sorts descending, shows headers and leaves out the total on request`;
  (`apps/sheets/tests/formula-beta-precision.test.ts`):
  `beta-based distributions match Excel to 12 decimals (functions-excel-2010.xlsx)`,
  `regularizedBeta and its inverse are accurate in the tails`, `error results stay Univer's`;
  (`apps/sheets/tests/unsupported-function-cache.test.ts`):
  `an outside-source formula keeps the file value, an error value included`,
  `an edit elsewhere never replaces an outside-source value`;
  (`apps/sheets/tests/formula-3d-reference.test.ts`):
  `a 3D reference argument expands to one argument per sheet in tab order`,
  `references that are not 3D arguments are left alone`,
  `a union argument of SUM reads as one argument per reference`,
  `a union that is not all references, or not an argument of such a function, is left alone`,
  `SUM over a 3D reference adds the cell on every sheet`.

  Not fixed here, each with its reason (the cells keep the file's value until an input
  changes, through the cached-value fallback):
  - `FORECAST.ETS` and its `.CONFINT`, `.SEASONALITY` and `.STAT` family keep the cached
    value (a function the engine lacks): Excel fits the AAA exponential smoothing with an
    undocumented parameter search, and a textbook fit (Holt's, least squares) differs from
    Excel's cached forecasts in the third digit (tdf131380.xlsx), so computing would show a
    wrong number where the cache is right.
  - Implicit intersection inside a legacy formula: of the result of a whole formula the grid takes
    the formula's own row or column (Own row below). Where Excel takes one cell of a range inside
    the formula (`SUM(Price*2)` in a file from before Excel 365), the engine reads all of it, as a
    dynamic array does, so such a formula is held (Held values below), and so is each `INDIRECT`
    (forum-mso-en4-134670.xlsx, tablerefsnamed.xlsx).
  - The spill reference `F5#` (held, Held values below), `@`
    on a range and a sheet name holding `!` (`'!"'!A1`) are not read by Univer's lexer; the
    fixtures are
    Excel's own operator tests (SimpleSpillOperatorFixture.xlsx, DynamicArrayFixture.xlsx,
    UnionSpillIntersectionOperatorTest.xlsx, full-range.xlsx).
  - Lotus transition formula evaluation (`<sheetPr transitionEvaluation="1">`, text counts
    as 0, `INDIRECT("Allo!C3..J14")` Lotus ranges): corn2.xlsx, acceleweflock.xlsx.
  - `MODE` among values that tie only in binary (2.8/0.1 is 27.999999999999996 in Excel,
    28 in Univer's decimal arithmetic): AGGREGATE(13, …) in functions-excel-2010.xlsx.
  - `TEXT` with a second elapsed token in brackets in one section (`[h]` twice), whose answer in
    Excel is not known, and with the rare codes `#_#/#` and an exponent of `#` alone (`#%e-#`), which
    are drawn by the rules above only where the file has no saved result or an edit changes the
    formula. Quoted text inside a format contributes no tokens. For these literal formats the editor
    keeps a usable file result under the held rule (`apps/sheets/tests/formula-gate-live.test.ts`,
    `TEXT keeps the saved result for an unsupported literal format only`).
  - `FORMULATEXT` of a dynamic-array formula: the reader writes `_xlfn.ANCHORARRAY(F2)` and
    `_xlfn.SINGLE(x)` back as `F2#` and `@x` without the spaces and `@` Excel shows
    (`=A42#+ H5#` reads `=A42#+H5#`).
  - Circular references (2026-11-27 run, 12 cells): Excel without iteration leaves a cycle's
    dependents at the value they had (circular.xlsx caches 0 for `=B2+1` over the cycle
    `B2=B2`; here it is 1, Circular formulas below), and with iteration stops after its own
    count and change limits (57535.xlsx, `=G2+1` of 00D4EE78301DA16F3BF92631CA9B68E6.xlsx).
  - `CELL("width")` (47804.xlsx, 9 cells): Univer answers the column width in pixels as a
    two-value array that spills; Excel's legacy formula shows the width in characters of the
    Normal font. The cells keep the file's value through the cached-value fallback.
  - `XLOOKUP` binary search (search mode 2 or −2) over mixed numbers and text (xlookup.xlsx):
    Excel compares across types (numbers before text), Univer searches each type apart.
  - `VLOOKUP` of an empty lookup value with column index 0 (errors.xlsx) answers `#N/A` in
    Excel, `#REF!` in Univer; `VAR.P` over a hidden-row `AGGREGATE` (functions-excel-2010.xlsx
    M22) differs from Excel in the 16th digit, visible only to `ROUND(…,12)`.
  - IronCalc (the CLI and the recalculation overlay) counts `TODAY` and `NOW` in the computer's
    time zone (`today_and_now_are_in_the_given_time_zone`, `recalc_tests.rs`).
  - IronCalc reads `Jan!B2:Jan!B5` as `Jan!B2:B5` when the two sheet names agree.
    Acceptance: `sheet read sums a range that names the same sheet at both ends`.
  - Headless recalculation treats holiday ranges as lists, skips blank LOOKUP keys,
    moves relative names from A1 with sheet-edge wrapping, and reports 3D arguments as
    uncomputed (`sheet read names held 3D cells and keeps stored results`). Normal probabilities and chi-square tails retain double precision.
    Legacy statistical names keep their spelling on save (`excel_spellings`).
    A relative name can read different cells at each use, so dependency checks treat
    it like OFFSET (`sheet check accepts a relative name in a calculated workbook`).
    Acceptance: `excel_workday`, `excel_weekend`, `excel_networkdays`, `excel_lookup`, `excel_lookup_halves_unsorted_keys`,
    `excel_relative_names`, `excel_three_sheets`, `excel_normal`, `excel_chisq`, `excel_legacy`.
  - Headless SUMX2MY2, SUMX2PY2 and SUMXMY2 pair entries in row order, including
    scalar inputs. Unequal lengths give #N/A and no numeric pairs gives #DIV/0!
    (`excel_saved_pairs`). LEFT and RIGHT accept logical and numeric text lengths
    (`excel_saved_lengths`). Direct logical arguments count in sample statistics
    and SUMSQ, which also counts direct numeric text (`excel_saved_arguments`).
    DEVSQ without numbers gives #NUM! (`excel_saved_empty_devsq`).
    MODE rejects text literals (`excel_saved_mode_text`). [DATE](https://support.microsoft.com/en-us/excel/functions/date-function)
    adds 1900 to years from 0 through 1899 (`excel_short_years`).
  - Headless AGGREGATE applies options 0–7 to plain references for functions 1–19 (`excel_range_aggregate`, `excel_range_options`, `excel_aggregate_probe`).
    Functions 14–19 also take a calculated array (`AGGREGATE(14,6,C1:C4/(B1:B4="a"),1)`), where
    [hidden rows and nested totals count](https://support.microsoft.com/en-us/office/aggregate-function-43b9278e-6aa7-4f17-92b6-e19993fa26df)
    whatever the option says (`excel_array_aggregate`). Left to Excel: an array that calls a function
    over a range (`ROW(C1:C4)/…`) or reads a whole column, and rows a filter hides under the options
    that keep hidden rows, which Microsoft does not document.
  - References joined into one by a comma (`SUM((A1:A2,C1:C2))`) are left to Excel
    (`sum_union_keeps_cached_value`); for a space and for AREAS see Reference operators above.
  - A sheet-qualified #REF! remains a reference error (`excel_qualified_error`).
  - LOOKUP keeps an exact hit over a later smaller key and takes the last duplicate (`excel_scalar_lookup`).
  - RANK.EQ accepts a single numeric cell as its reference (`excel_scalar_rank`).
  - MINA and MAXA include logical and text cells just as in ranges (`excel_scalar_extrema`).
  - EDATE retains day zero in the 1900 system (`excel_scalar_month`).
  - ISOWEEKNUM follows Excel weekdays before March 1900 (`excel_scalar_week`).
  - DOLLAR intersects a range with the formula cell (`excel_scalar_currency`).
  - IronCalc still answers `#REF!` for `INDIRECT`
    of a table's column (`INDIRECT("Items[Cost]")`) and for a quoted reference to another workbook (the file's
    external-link cache is not used, so `IFERROR(…,0)` over it answers 0); each is in
    `ironcalc_base`. It lacks `FORECAST.ETS` and its family, `GETPIVOTDATA`,
    `GROUPBY` and the outside-source functions; a CLI `sheet read` or `sheet apply` that
    recalculates them answers `#NAME?`. The gaps are reported upstream and listed for the
    user in `packages/cli/README.md` (Formula engine limits), which `gladoffice guide
sheets` and the agent skill point to. `ironcalc_base` was kept unvendored on 2026-11-07
    and 2026-11-25; since the owner decision of 2026-12-02 it is vendored (next bullet), so
    each of these can now be fixed in the vendored crate, one owner-approved edit at a time.

- **Escapes in formula text:** a formula is an `ST_Xstring` as cell text is, so it carries the
  same `_xHHHH_` escapes (ECMA-376 §22.4.2.4): `="_x0041_"` is stored as `"_x005F_x0041_"`, as
  Excel stores it. The readers decode a cell's `<f>` (a shared formula's followers expand from
  the decoded master) and every writer encodes it, the converted workbooks included, and so does a
  rename of a sheet or a column, or a move, that rewrites it in place. A chart's `<c:f>` and the
  x14 extension's `<xm:f>` are plain strings (`xsd:string`) and have no escapes; a rule's, a
  validation's and a defined name's formula are read and written as they stand. IronCalc
  reads the stored text as it is, so its result of such a formula is not used. Tests:
  `formula_text_decodes_its_escapes`, `converted_formulas_and_text_keep_a_literal_escape`
  (xlsx-engine), `formula-escapes.test.ts` (xlsx-gateway; `a sheet renamed to
a name with an escape is written escaped into a cell's formula, plain into a chart's`).

- **Formula functions the headless engine adds (owner approval 2026-11-18, vendored by owner
  decision 2026-12-02):** two engines compute formulas, the editor's grid engine (Univer)
  and the headless engine (IronCalc compiled to WebAssembly, `packages/xlsx-wasm`), which
  recalculates for the save's formula results, `sheet apply` and `sheet read`; both give
  the same value.

  | Function                                           | Editor                               | Headless (IronCalc) |
  | -------------------------------------------------- | ------------------------------------ | ------------------- |
  | `LET(name1, value1, …, calculation)`               | Univer                               | added               |
  | `HYPERLINK(link, [friendly_name])`                 | Univer                               | added               |
  | `FORECAST(x, ys, xs)`, `FORECAST.LINEAR`           | Univer                               | added               |
  | `REGEXTEST(text, pattern, [case_sensitivity])`     | added (`formula-extra-functions.ts`) | added               |
  | `FIXED`, `DOLLAR`                                  | Univer with decimal rounding         | added               |
  | `SUMPRODUCT(array1, …)`                            | Univer                               | added               |
  | `XIRR`, `IRR`, `MIRR`, `XNPV` over array constants | Univer                               | fixed (was #VALUE!) |
  | `INDEX(array, 0)`, `MATCH(x, array, 0)`            | Univer                               | fixed (was #VALUE!) |
  - **INDEX takes an array (second trial, 2026-12-11).** Excel reads INDEX's first argument
    as an array, so `IFERROR(INDEX(A2:A13, MATCH(TRUE, INDEX(F2:F13>0, 0), 0)), "none")`
    finds the first month with a profit in a plain formula. IronCalc refused row 0 with
    `#VALUE!`, so IFERROR answered "none" where the editor, the PDF and LibreOffice give the
    month. The headless engine now computes an operator over ranges in INDEX's first argument
    element by element, takes row or column 0 as the whole column, row or range, and MATCH
    finds an exact match in such an array (match type 1 or -1 there is not computed).
    `src/functions/gladoffice/index_array.rs`; acceptance: Rust
    `index_zero_and_match_over_an_array_find_the_first_month`, and
    `packages/cli/tests/xlsx-trial-ops.test.ts › the break-even INDEX/MATCH formula reads the
first month`.
  - **Headless engine.** `ironcalc_base` 0.7.1 is vendored in
    `packages/xlsx-wasm/vendor/ironcalc_base` and applied through `[patch.crates-io]`; the
    vendor README lists every change. The added functions live in
    `src/functions/gladoffice.rs`; their names are looked up after the bitcode language
    tables, so the tables stay as upstream ships them and formulas use the English names (as
    xlsx files store them). The native sidecar crate applies the same patches, so its own
    `cargo test` runs the vendored crates too; `bun run --filter @gladoffice/xlsx-wasm
test` runs the vendored crate's whole Rust suite, so CI and `test:affected` do too.
  - **Not computed rather than wrong.** Where the headless engine is not sure it matches
    Excel it answers "not computed": `#NAME?`, which the save's formula results, the
    recalculation overlay and `sheet apply` treat as "keep the value the file stores". The
    whole formula is then not computed, even under `IFERROR`/`ISERROR`, and so is every
    formula that reads its result. The cases are named below.
  - **TEXT (2026-12-08).** IronCalc's own formatter answered `#VALUE!` for elapsed time
    (`[h]`, `[s]`), `£` and `¥` codes and Apache POI's exponent and fraction codes, and
    grouped digits wrongly (764 of the TEXT cells of the four TEXT test files of the corpus).
    The CLI hands the engine the editor's formatter (`set_text_format` of
    `@gladoffice/xlsx-wasm/engine`, with `textFunction` of
    `@gladoffice/sheets-core/display-text`, in the workbook's date system), so `sheet read`
    and `sheet apply` answer TEXT as the grid does, a number written as text formatted as
    that number, any other text or a logical value by the text section. The editor's engine
    worker sets the same formatter before each recalculation (the recalculation overlay and
    the save's formula results), loading it on the first one, so the worker starts as light
    as before. Without a host formatter IronCalc's own formatter answers. Both
    engines run one case table taken from the corpus files' cached values
    (`packages/sheets-core/tests/text-function-cases.json`). Acceptance:
    `textFunction matches Excel on the shared case table`,
    `TEXT in the CLI matches Excel on the shared case table`,
    `text_formats_with_the_host_formatter`.
  - **LET.** A name whose value is a reference, a name or a constant is replaced by it before
    the calculation runs, so a reference stays a reference (`LET(x,E2,ROW(x))` is 2); any
    other value is computed once, where it is first read, and every later read takes that
    result (once per context: inside SUMPRODUCT and outside it), so names reading each
    other twice over (`t2,t1+t1`) cost one evaluation each, and SUMPRODUCT still sees what a
    name stands for (read from its expression once, when it is bound, so `SUMPRODUCT(t60)`
    walks no doubled tree). ISREF of a computed name is TRUE only when its value is a
    reference (`LET(rg,OFFSET(…),ISREF(rg))` is TRUE,
    `LET(rg,INDIRECT("Missing!A1"),ISREF(rg))` FALSE). No text grows past Excel's 32,767 characters, counted in UTF-16
    units (an emoji counts 2, a CJK character such as U+754C 1) by one helper (`TextBudget`) before the text is built:
    `&`, CONCAT, CONCATENATE, TEXTJOIN, REPT and SUBSTITUTE predict their length and answer
    #VALUE! past it (`LET(a,REPT("x",16384),a&a)`, `SUBSTITUTE(A1,"x",A2)` over two full
    cells; upstream's REPT counted UTF-8 bytes in 32 bits, so `REPT(UNICHAR(30028),12000)` was refused
    and `REPT("xx",2E9)` wrapped past the check), and any other function's text result past
    it is #VALUE! too; SUBSTITUTE of an instance the text does not hold is the text unchanged.
    BASE's minimum length past 255 is #NUM!, as in Excel, before any padding is built
    (`BASE(1,2,1E15)` aborted the engine). TEXTJOIN takes a list of delimiters (a range or an array, at most
    32,767 of them) and uses them in turn, as Excel does
    (`TEXTJOIN({",","/"},TRUE,"a","b","c")` is `a,b/c`); a value may use the names before it, a nested LET hides an outer name, and a
    name is visible only in its own formula. A nested LET's own names are renamed before an
    outer value is put in, so the value keeps its meaning (`LET(x,Rate,LET(Rate,2,x))` is the
    workbook's Rate). Names come typed (`x`) or from a file (`_xlpm.x`). Not computed: a
    name declared twice in one LET (Excel refuses it), a value calling RAND or RANDBETWEEN
    (written out twice it would differ), and a formula whose LETs write out more than 20,000
    nodes (an array constant counts each element; a computed value is written out as its
    name, one node), counted while they are written and over every evaluation of a nested
    LET, so neither doubling names nor LETs nested in LETs can exhaust the engine; a name with
    letters past ASCII does not parse (`#ERROR!`, kept the same way). A saved file stores the names as `_xlpm.name` and the call as
    `_xlfn.LET` (the Office compatibility repair, Formula storage forms), a name only from
    its declaration and after its own value, so `LET(rate,rate+1,rate)` still reads the
    workbook's `rate` in its value, and a column range spelt like a name (`SUM(X:X)` in
    `LET(x,…)`) stays a column range (two column letters up to XFD around a colon, spaces
    allowed: `X : X`; letters past XFD, `zzz:zzy`, are names); the editor shows them bare.
  - **HYPERLINK** returns the friendly name, else the link; an error in the link is the
    result. A number or logical friendly name keeps its type in both engines
    (`ISNUMBER(HYPERLINK(url,42))` is TRUE; the editor's fix is in `formula-excel-fixes.ts`).
    The cell's link itself is the editor's link handling; the value is what the grid and
    `sheet read` show. Univer links only a text value, so such a cell is not clickable in the
    editor (owner decision, 2026-12-03: the type is kept).
  - **FORECAST / FORECAST.LINEAR** fit the least-squares line through the numeric (x, y)
    pairs of two lists (ranges on any sheets, arrays): an error in either list is the
    result, lists of different sizes as written are #N/A (`FORECAST(3,A:A,B1:B2)`), no
    numeric pair or every x equal is #DIV/0!, a forecast past the largest number #NUM!. Only
    when both lists are whole columns are they cut to the used rows.
  - **REGEXTEST** follows Excel: case_sensitivity 0 (default) matches case, 1 ignores it, a
    logical or plain decimal text counts, any other value is #VALUE!. Both engines accept
    only one pattern subset (`regex_subset.rs` headless, `regex-subset.ts` in the editor):
    literals, `.`, `^`, `$`, classes, ASCII `\d \w \s` and their negations, `\n \t \r \f`,
    `\v` as PCRE2 reads it (any vertical space: line feed, vertical tab, form feed, carriage
    return, U+0085, U+2028, U+2029), escaped punctuation, groups `( )` and `(?: )`, `|`, and
    `* + ? {n} {n,} {n,m}` (counts up to 1000); a quantified group may hold no quantifier or
    `|`, and the pattern's worst-case work on its text ((text length + 1) times each
    quantifier's range times the number of alternatives of each group) stays under one
    million steps (about 7 ms in V8), so the editor's backtracking `RegExp` cannot stall the
    grid: `^a+$` is computed on a text of up to 999 characters, not on a longer one. The
    editor's element-wise call spends one budget of 50 million steps over all its elements
    (`regexBudget`), which also pays for reading each text and pattern (their lengths, whether
    the pattern is kept or refused); the elements past it are #VALUE!, unread (the headless engine tests one text per
    call). PCRE2's `$`
    also matches before a final line feed and the engines' does not, so `$` on a text that
    ends in a line feed is refused. Both write the pattern in one form (`.` is `[^\n]`, `\d`
    is `[0-9]`) and compile it once per pattern. A pattern longer than 1,000 characters is
    outside the subset in both (V8 cannot compile some longer ones; `MAX_PATTERN`), so is a
    count bound of five digits or past 1,000 (`a{1,99999}`), and a valid pattern
    the browser's compiler still refuses is #VALUE!, never an error. A number between 0.0001 and 10^15 is read as
    text by one rule in both: its exact value to 15 significant digits, a tie rounded away
    from zero, trailing zeros dropped, no exponent. Outside the subset, for another number,
    and for a range or array headless, the headless engine does not compute and the editor
    answers #VALUE!. The editor works element by element over the text, the pattern and the
    mode (a single row or column stretches, past a shorter one is #N/A; a result of more than
    200,000 cells is #VALUE!, checked from the arguments' addresses before any value is
    read: `REGEXTEST(A1:XFD1048576,"a")`; a whole column or row is #VALUE!,
    `REGEXTEST(A:A,"a")`, `REGEXTEST(9:9,"a")`: the editor's sheet is narrower than Excel's,
    so its result would have another size, and the headless engine computes no range here
    either). The case table
    `apps/sheets/tests/regextest-cases.json` runs through both engines. Stored as
    `_xlfn.REGEXTEST` (REGEXEXTRACT and REGEXREPLACE are marked too,
    `withFutureFunctionMarkers`), and as a dynamic array (`t="array"`, `cm="1"`,
    `spillsDynamicArray`) when an argument may be a range or an array: a range, an array
    constant, a spill reference (`A1#`, `ANCHORARRAY`), a bare name a LET or the workbook
    may bind to a range (a single value then spills as one cell), or a call that may return a
    range or an array: a function that always returns one value (SUM, COUNT, AVERAGE, MAX,
    MIN, TEXTJOIN, ROWS, …) does not (TEXTJOIN does when its ignore_empty may be an array,
    which lifts the call; its delimiter may be a list Excel cycles through, `A1:B1`); an element-wise function or one that returns one of its
    arguments (UPPER, LEN, IF, IFERROR, CHOOSE, …) does when one of its arguments may; any
    other (OFFSET, INDIRECT, INDEX, the dynamic-array functions, a function the gateway does
    not know) is taken to; REGEXEXTRACT also with a
    return mode other than 0 (every match, or the capture groups).
    Insert Function lists it through the fallback catalogue (`chrome/function-fallback.ts`,
    key `dlgFnDescRegextest`).
  - **SUMPRODUCT** multiplies arrays of the same size element by element and sums: text,
    logicals and blanks inside ranges and arrays count as 0 (a cell given alone counts like
    a one-cell range), except that numeric text in an explicit one-cell range stays uncomputed (`sumproduct_single_text_range`). An error propagates, different sizes are #VALUE!. Inside its
    arguments comparisons and unary minus work element by element over ranges (one cell
    included) and arrays, a blank compares with a logical as FALSE, and `--x` converts to a
    number (the parser used to fold it away), so `SUMPRODUCT((A2:A9="x")*B2:B9)` and
    `SUMPRODUCT(--(B2:B9>0))` compute. A whole column is cut to the rows any sheet uses plus
    one blank row, which counts once for every row cut away, so `SUMPRODUCT(--(A:A=0))`
    counts the blanks too. Arguments are multiplied in as they are evaluated, so only the
    running product and one argument are held. Not computed: an argument that calls an
    unchecked function (`SUMPRODUCT(ROW(A1:A3))`, `SUMPRODUCT(IF(…))`: it would need array evaluation
    of that function, which the headless engine lacks), an array operation the engine lacks
    (`A2:A3&""`, #N/IMPL! inside), arithmetic between arrays of different sizes (Excel
    stretches a single row or column, `A1:A3*B1:C1`; the engine does not), whole columns
    mixed with other ranges, names or multi-row arrays, a whole row, and more than 200,000
    cells in one range or in one element-wise result (checked from the operands' sizes
    before the result is built: `A1:A400*B1:XFD1`), more than 32 MiB of text copied out of the
    cells of one range (a long shared string read by many cells; counted on the arithmetic
    path too, `SUMPRODUCT(A1:A2000*1)` and `SUM(A1:A2000*1)`), and a single logical or
    text argument. A range written bottom-up or right-to-left (a defined name
    `Sheet1!$A$3:$A$1`) is read top-left to bottom-right, and no size check lets a range
    with a negative side through to an allocation.
  - **Arithmetic over a range outside SUMPRODUCT** (`=SUM(A1:A3*2)`) keeps upstream
    IronCalc's element-wise answer (12 for 1, 2, 3) up to one whole column (1,048,576 cells,
    as upstream computes `SUM(SIN(A:A))`, for one range and for the result of two:
    `SUM(A1:A200001*B1:B200001)` computes); a larger range or result is
    not computed before its array is built (`=SUM(A1:XFD1048576*1)`, `cast.rs`). Excel's own
    answer for such a plain stored formula is the legacy one (implicit intersection; Excel
    365 saves a formula it computes as an array with `t="array"`, which the app reads
    as its stored value and the CLI does not recompute), so the element-wise answer can differ from Excel's for a
    hand-written legacy file. Not changed here: an open item (TODO.md).
  - **A blank compares with a logical as FALSE** everywhere (`=A9=FALSE` is TRUE for a blank
    A9) in the headless engine, and in the editor with the blank first (the editor's
    `=FALSE=A9` is still FALSE, TODO.md).
  - **Ranges under comparisons and signs elsewhere.** A stored formula is a legacy one
    (a workbook with array or data-table formulas never reaches this engine on save: the
    values rule in Formula results in the saved file gives it no recalculated value at all).
    An empty logical or error result (`t="b"` or `t="e"` with
    `<v/>`) is no stored result either; an empty text result (`t="str"`) is the formula's "".
    The CLI recomputes no formula of a workbook that holds an array formula, found by the
    engine's formula index (`<f t="array">` in either quote style, dynamic arrays included;
    a sheet whose formula index is too large or too slow to read counts as holding one, so
    the CLI never fails on it; a read or CSV export of one sheet indexes every sheet, as a
    stored value may read an array on another one): `sheet read` and CSV `convert` show the values the file
    stores, leave a formula without one empty, and warn even when every formula in reach has
    a stored value (it may be stale); `sheet apply`, `create` and `convert` to .xlsx follow
    Formula results in the saved file like every workbook (no engine value written, in a new
    workbook either; a changed workbook's formulas lose their values, fullCalcOnLoad set; the CLI says Excel
    recalculates on open only when the written workbook part has the flag, and warns
    otherwise); formulas-to-values, sorting by a formula column and a pivot over
    formulas reject that op alone in an array workbook, so best-effort mode applies the
    others. A read gives one `array_formulas_not_recomputed` warning naming the array
    cells. A workbook the engine cannot load (data tables) keeps its stored values the same
    way on a read or CSV and JSON export, reported as `not_evaluated` and by the warning
    `formula_not_evaluated`; attributes the standard makes optional, such as the width of a
    `<col>` and the address of a cell, never stop the engine), so a
    range compared or signed in a
    single-value argument (`IF($A:$A="x",1,0)`, `=-B1:B3`) is intersected with the
    formula's cell, as Excel does, also on another sheet (`=-Inputs!A1:A3` in row 2 reads
    `Inputs!A2`, `=-Inputs!A1:C1` in column B reads `Inputs!B1`; upstream refused it); one that reaches a function taking arrays
    (`MAX(-B1:B3)`, `SUM(B1:B3>1)`) is not computed. A comparison of a one-cell range
    still has a single result (`AND and OR compare a one-cell range`).
  - **Numbers compare** after rounding to 15 significant digits with a tolerance relative to
    their size, so `0.1+0.2=0.3` is TRUE and `1E-17>0` is TRUE (upstream's absolute
    tolerance made every number under 2.2E-16 equal to 0), alone and element by element.
    Arithmetic that overflows is #NUM! where it happens, so it never compares equal to
    anything (`(1E200*1E200)=0` is #NUM!), and so is a SUMPRODUCT that overflows
    (`SUMPRODUCT({1E200},{1E200})`).
  - **MIRR** without a positive flow, or without a negative one, or at a finance or
    reinvestment rate of -100 %, is #DIV/0! in both engines, also in each element of an
    array result. **XNPV** needs its three
    arguments (two are #ERROR!); at a rate of 0 it sums the flows (10 for `{-100,110}`) in
    both, a negative rate is #NUM! headless (upstream refused 0 too). **FORECAST** divides
    before it sums and scales the deviations to at most 1 before it multiplies them, so a
    constant line near the largest number (`{1E308,1E308}`, also over x values
    `{-1E200,1E200}`) does not overflow; where the scaled distance from the mean overflows,
    the slope is taken back to the lists' units first (`FORECAST(1E300,{0,1E-10},{0,1E-10})`
    is 1E300), and otherwise not, so a steep line still answers at its own points
    (`FORECAST(0,{0,1E300},{0,1E-10})` is 0).
  - **Formula text written back** keeps the brackets a sign or a percent needs:
    `-("a"&"b")` and `(A1+1)%` are written as read, `--(A1:A3>0)` as `-(-(A1:A3>0))` (the
    upstream writer dropped them: `-(-A1:A3>0)`), and `(-(2*3))^2` as `-(2*3)^2` (upstream
    wrote `-2*3^2`, which Excel reads as -18).
  - **A sheet name past ASCII** (`Café`) is kept when a stored error's origin is read again,
    so "not computed" reaches the formulas reading the cell there too.
  - **Nested arrays** (`nested_arrays`). SUM, COUNT, COUNTA, AVERAGE, MIN, MAX, PRODUCT,
    INDEX, MATCH, XMATCH, XLOOKUP, ROWS, COLUMNS, SUMPRODUCT and TEXTJOIN can consume
    FILTER, UNIQUE, SORT, SORTBY, SEQUENCE, TRANSPOSE, TAKE, DROP, CHOOSECOLS, CHOOSEROWS,
    TOCOL, TOROW, HSTACK, VSTACK, MMULT and FREQUENCY. Blanks stay distinct from zero.
    Unchecked consumers and formulas returning arrays stay uncomputed
    (`nested_arrays_held`). Only the editor spills. Formula spelling and stored spill results are unchanged.
    In the grid SEQUENCE and RANDARRAY may be larger than the grid from the formula's cell on,
    which Univer answers with `#REF!`: a function around them takes the array, and a result with
    no room is `#SPILL!`. CHOOSECOLS and CHOOSEROWS take lists of positions (`{1,3}`) there
    (`formula-array-functions.ts`; `an array inside a function may be larger than the grid`,
    `CHOOSECOLS and CHOOSEROWS take a list of positions`, `formula-excel-functions.test.ts`).

  Acceptance: (Rust, `vendor/ironcalc_base/src/test/test_gladoffice_functions.rs`)
  `let_binds_names_typed_and_from_files`, `let_names_do_not_leak_into_other_cells`,
  `let_keeps_references`, `let_refuses_a_name_declared_twice`,
  `unicode_let_names_compute_or_are_left_to_excel`,
  `let_does_not_hide_a_function_array_from_sumproduct`,
  `not_computed_survives_iferror_and_reaches_readers`,
  `hyperlink_shows_the_friendly_name_or_the_link`,
  `forecast_linear_fits_the_least_squares_line`,
  `forecast_checks_sizes_errors_sheets_and_variance`, `regextest_matches_with_optional_case`,
  `regextest_case_table_matches_the_editor`, `sumproduct_multiplies_and_sums_arrays`,
  `sumproduct_cuts_whole_columns_and_counts_their_blank_rows`,
  `whole_rows_and_huge_arrays_are_not_computed_fast`,
  `legacy_comparisons_intersect_their_ranges`,
  `sumproduct_reads_one_cell_ranges_and_cells_like_ranges`,
  `xirr_and_irr_take_array_constants`, `scalar_comparisons_and_negation_are_unchanged`;
  (Rust, `test_gladoffice_limits.rs`) `a_broadcast_too_big_is_refused_before_it_is_built`,
  `let_counts_its_written_out_size_while_it_writes_it_out`,
  `a_nested_let_does_not_capture_a_name_from_outside`,
  `xnpv_without_dates_is_an_error_not_a_crash`,
  `not_computed_reaches_readers_on_a_sheet_with_an_accented_name`,
  `forecast_compares_list_sizes_before_cutting_whole_columns`,
  `an_unimplemented_array_operation_in_sumproduct_is_not_computed`,
  `regextest_reads_v_as_any_vertical_space_and_refuses_dollar_before_a_final_line_feed`,
  `mirr_at_minus_100_percent_is_div0_as_in_the_editor`,
  `hyperlink_keeps_the_type_of_its_friendly_name`,
  `a_comparison_under_a_minus_sign_is_written_back_in_brackets`, `a_blank_cell_equals_false`,
  `arithmetic_over_a_range_too_big_is_not_computed_before_it_is_built`,
  `let_counts_every_element_of_an_array_constant_it_copies`,
  `sumproduct_counts_the_text_it_holds_before_it_holds_too_much`,
  `ranges_of_one_size_multiply_outside_sumproduct_up_to_a_whole_column`,
  `a_legacy_intersection_reads_another_sheet`,
  `a_product_under_a_minus_sign_is_written_back_in_brackets`,
  `a_tiny_positive_number_compares_above_zero`,
  `xnpv_at_a_zero_rate_sums_the_flows_as_the_editor_does`,
  `forecast_of_a_constant_line_near_the_largest_number`,
  `sumproduct_arithmetic_counts_the_text_it_holds_too`,
  `a_name_for_a_range_written_bottom_up_reads_top_down`,
  `a_let_value_is_evaluated_once_however_often_it_is_read`,
  `a_legacy_intersection_reads_a_row_on_another_sheet`,
  `an_overflow_compares_as_an_error_not_as_equal`,
  `regextest_takes_patterns_of_up_to_1000_characters_as_the_editor_does`,
  `sumproduct_over_doubling_let_names_reads_each_name_once`,
  `no_text_grows_past_excels_32767_characters`,
  `forecast_far_along_a_line_fitted_from_tiny_steps`,
  `an_overflow_inside_sumproduct_is_an_error`,
  `isref_of_a_computed_let_value_answers_as_its_expression`,
  `every_text_builder_counts_utf16_units_before_it_builds`,
  `textjoin_cycles_through_a_list_of_delimiters`,
  `isref_in_a_let_is_true_only_for_a_reference_this_call_resolved`,
  `base_refuses_a_minimum_length_past_excels_255_before_it_pads`,
  `forecast_keeps_a_tiny_result_from_huge_known_xs`,
  `substitute_with_two_arguments_is_an_argument_error_not_a_panic`,
  `indirect_resolves_a_defined_name_to_its_reference`; (unit,
  `apps/sheets/tests/formula-excel-functions.test.ts`) `checking a pattern of many counted
atoms takes linear time`; (unit, `apps/sheets/tests/future-functions.test.ts`) `reads TEXTJOIN
as an array when its ignore_empty is one`;
  (CLI,
  `packages/cli/tests/xlsx-recalculation.test.ts`) `sheet apply writes the functions the
headless engine adds, and a read computes them`, `sheet read and CSV convert of a workbook with a
dynamic-array formula show its stored values, with one warning`, `sheet read and CSV convert
of a workbook with a legacy array formula show its stored values, with one warning`, `sheet
apply on a workbook with a dynamic-array formula leaves every formula without a value and
sets fullCalcOnLoad` (and with a legacy array formula), `convertToValues refuses a workbook with
an array formula rather than store engine results`, `a workbook without array formulas recomputes on
read; an apply leaves its formulas without values`, `a refused convertToValues in an array workbook leaves
best-effort mode to apply the other ops`, `reads and exports of an array workbook warn even
when every formula in reach is cached`, `an empty stored logical of an array formula is no
result in read and CSV`, `a formula index too large to check counts as holding array formulas, never
as a failure`, `a value-changing apply writes one fullCalcOnLoad into a
single-quoted calcPr` (and an `x:`-prefixed one, also with a single-quoted `r:` binding), `a
value-changing apply keeps every part deflated`, `a read of one sheet warns when any sheet holds an array
formula, its cached values included`; (CLI, `packages/cli/tests/xlsx-no-engine.test.ts`) `a
value-changing apply without the engine leaves formulas without values`; (unit,
  `apps/sheets/tests/formula-results-save.test.ts` and `apps/sheets/tests/bridge-engine.test.ts`)
  the values rule's tests in Formula results in the saved file; (Rust,
  `apps/sheets/native/xlsx-engine/src/tests.rs`) `an_empty_logical_or_error_value_is_no_value`;
  (CLI, `packages/cli/tests/xlsx.test.ts`) `a workbook with a
legacy array formula reads and converts, the array cell keeping its stored value`, `marks spill
formulas as dynamic arrays and never caches #NAME?`; (CLI, `packages/cli/tests/licences.test.ts`) `the
licence list carries both IronCalc licence texts the spreadsheet WebAssembly needs`, `the
licence list carries every other Rust crate and the Rust standard library in the spreadsheet
WebAssembly`; (unit,
  `apps/sheets/tests/future-functions.test.ts`)
  `marks REGEXTEST and keeps HYPERLINK, FORECAST and SUMPRODUCT classic`, `marks a REGEXTEST
over a range or an array as a dynamic array`, `marks a regular expression over a spill
reference, and REGEXEXTRACT returning several matches or groups`, `marks a regular
expression over a name, which a LET or the workbook may bind to a range`; (unit,
  `packages/ooxml-repair/tests/formulas.test.ts`) `a LET name's own value still reads the
outer name`, `a column range spelt like a LET name stays a column range`; (unit, `apps/sheets/tests/formula-excel-functions.test.ts`) `the editor
computes LET, HYPERLINK, FORECAST.LINEAR, SUMPRODUCT and XIRR over array constants`,
  `REGEXTEST matches with optional case, refuses bad patterns and answers per cell`,
  `regexTest matches with optional case and refuses patterns outside the shared subset`,
  `REGEXTEST gives the case table results both engines share`, `regexTest reads \v as PCRE2
does and refuses $ before a final line feed`, `REGEXTEST refuses a result grid too big
before building it; HYPERLINK keeps its friendly name type; MIRR at -100 %`, `a blank cell
equals FALSE, as in the headless engine`, `the elements of one REGEXTEST call share one cost
budget`, `REGEXTEST reads a reference size before building its values`, `reading a text and a
pattern spends the budget too, refused or not`, `MIRR at -100 % is #DIV/0! inside an array
result too`, `Insert Function lists REGEXTEST from the fallback catalog`; (unit,
  `apps/sheets/tests/future-functions.test.ts`) `reads a regular expression over a call by what
the call returns`; (unit, `packages/ooxml-repair/tests/formulas.test.ts`) `letters past the
last column (XFD) are LET names, not a column range`.

- **Excel cell display:** Auto rows grow for fonts and wrapping; fixed and spacer heights
  stay unchanged, and unwrapped fonts never shrink stored heights. Whole-cell baseline
  shifts, double and cell-wide accounting underlines render in the grid and print.
  Acceptance: `Excel fixture fonts grow auto rows while fixed and stored heights survive`,
  `excel_fixture_cell_font_effects_reach_the_wire`, `Excel whole-cell font effects reach the grid`,
  `whole-cell font effects print with shifted baselines and double accounting lines`,
  `accounting underlines draw across the cell with one or two strokes`.
- **Chinese numerals (2026-11-06, checked against Excel 2024's PDF of
  `fixtures/sheets/27`):** a number under a `General` format with `[DBNum1]` or
  `[DBNum2]` shows as Excel reads it out in Chinese: 12345 under
  `[DBNum2][$-804]General` reads in the financial numerals (U+58F9 U+4E07 U+8D30 ...),
  under `[DBNum1]` in the plain ones (units ten, hundred, thousand within each four
  digits, ten thousand and hundred million between them, one zero for a run of zeros, `-` and the
  decimal point kept, decimals digit by digit). `[$-404]`, `[$-C04]` and `[$-1404]` give
  the Traditional forms; a Japanese or Korean locale tag, `[DBNum3]`,
  digit placeholders (`0`, `#`) and years of two digits keep Arabic digits. Dates and times read
  as the Chinese entries of Excel's Format Cells show them (2027-01-01; before, they kept Arabic
  digits): the year and a leading zero digit by digit, months, days and hours as numbers, ten
  without a one before it; the Chinese marker for morning and afternoon (U+4E0A U+5348 `/`
  U+4E0B U+5348) makes a 12-hour clock as `AM/PM` does. In `TEXT`, `[DBNum2]` alone is General, and it
  knows the names Excel gives General in Chinese, Japanese and Korean (`TEXT writes an amount in
words from [DBNum2] alone and from the Chinese name of General`). Display only: the
  formula bar, copies and the file keep the number. Acceptance (unit,
  `packages/sheets-core/tests/numfmt-dbnum.test.ts`):
  `[DBNum2] General reads a number out in financial numerals`,
  `[DBNum1] General reads a number out in ordinary numerals`,
  `zeros, decimals and signs read as Excel shows them`,
  `Traditional locales use Traditional numerals`,
  `the section that shows the value alone gives the numerals and the locale`,
  `quoted and escaped digits stay as written`,
  `named locales: the Chinese ones have their numerals, any other keeps Arabic digits`,
  `dates and times read as the Chinese formats of Excel’s Format Cells show them`,
  `shows the Chinese marker for morning and afternoon on a 12-hour clock`
  (`number-format.test.ts`),
  `formats without General or with a non-Chinese locale are left alone`.
- **One number formatter for the grid and the text (2026-11-24, from the Sheets fidelity
  harness, `tools/sheets-fidelity`):** the grid (`numfmt-fix.ts`) and `displayText` (the CLI's
  `sheet read` and CSV, the harness) format a value with the same
  `@gladoffice/sheets-core/number-format`; only the width rules (General shrunk to the column,
  `*x` fill, `####`) stay in the grid. Where Excel differs from numfmt it shows: a plain digit
  pattern (`0`, `#,##0`, `0.00`, `0.0#`, `0.0%`) prints the value's 15 significant digits padded with
  zeros, rounded half away from zero on the decimal digits and never in exponent form
  (347.99232604148267 under fifteen decimals is 347.992326041483000, 0.0595 under `0.0%` is 6.0%,
  1.87e-8 under ten decimals is 0.0000000187), `#` decimals dropping their trailing zeros
  (3174499.9999999995 under `#0.#################` is `3174500.`, the point kept as Excel
  keeps it), a scientific pattern rounds its mantissa the same way (1035 under `0.00E+00` is
  `1.04E+03`, in `TEXT` too, and in the section of the value's sign), and elapsed seconds (`[s]`) count as a duration; an extended LCID's numeral shape (`[$-NNCCLLLL]`, NN
  02 to 10) gives that script's digits (123 under `[$-3000401]0` is U+0661 U+0662 U+0663;
  Persian 03 under an Arabic locale is the Eastern Arabic digits, as LibreOffice reads it); a
  `[$-411]` date spells out the Japanese era (`g` its letter, `gg` its first character, `ggg`
  its name, `e` and `ee` the year of the era: 45440 is Reiwa 6, `R6`); `[$-F800]` is the system long date and `[$-F400]` the system time; text takes the
  pattern's text section. The reader takes an ISO date cell (`t="d"`) as the date's serial in
  the workbook's date system, and builtin format 22 without a host short date is
  `m/d/yyyy hh:mm` (like 14). Acceptance (unit, `packages/sheets-core/tests/number-format.test.ts`,
  `display-text.test.ts`, `apps/sheets/tests/numfmt-fix.test.ts`, the reader's Rust tests):
  `keeps 15 significant digits and pads the rest with zeros`,
  `rounds the decimal digits half away from zero`,
  `rounds the mantissa of a scientific format on its decimal digits`,
  `rebuilds tiny values numfmt prints in exponent form`,
  `drops trailing zeros down to the required decimals under # placeholders`,
  `tells calendar dates from times`,
  `shows numeral shapes of an extended LCID`, `spells out Japanese eras under a ja locale tag`,
  `shows the system long date for [$-F800] (Issue364.xlsx)`,
  `shares the grid formatter: corpus cells numfmt alone shows wrong`,
  `flows through fixFormattedValue`,
  `iso_date_cells_read_as_serials_in_the_workbook_date_system`.
- **Region formats (owner decision, 2026-12-07; shell.md, Settings › Region):** what Excel
  takes from the machine's regional settings comes from the Region in the app, en-US in the
  CLI unless `convert --region XX` (MCP `convert`'s `region`) names one. The region's locale
  is its main language with the region (`de-CH`, `en-US`, `ja-JP`;
  `@gladoffice/sheets-core/region-formats`), with the Gregorian calendar and Latin digits:
  - builtin formats 14 and 22 (and 55, 56) take the region's short date, given to the engine
    when a workbook or CSV opens (`shortDatePatternForSystemLocale`), so the grid, the
    engine and Save (which writes 14 back for it) agree. A frame reads the Region when it
    opens its workbook. Merge sources use that same Region even if Settings has changed
    (`merge sources keep the open workbook’s Region` in `web-bridge.test.ts`);
  - `[$-F800]` is the region's long date and `[$-F400]` its time (`Intl` full date and
    medium time, as Excel patterns: `dddd, d. mmmm yyyy` and `hh:mm:ss` in Germany);
  - every number shows the region's decimal and group separators and day and month names
    (numfmt's `locale`, in Univer's grid formatter and in ours alike), unless the format's
    own `[$-LCID]` tag names another locale. The decimal and group separators are `Intl`'s
    for the locale (owner decision, 2026-12-09: Mexico writes `1,234.5`, though numfmt's
    `es-MX` is Spain's; Austria groups with a space, not numfmt's `.`; Switzerland and
    Liechtenstein with the apostrophe `Intl` writes); where numfmt's differ, its locale takes
    `Intl`'s, so display and reading agree. Where numfmt has no tables for
    the locale (Estonia, Malaysia, Kenya, Iran…), its separators, month and day names and AM/PM
    come from `Intl`; Excel's one-letter `a/p` shows `a` or `p` in every region, as in Excel;
    a long date keeps the words `Intl` writes around it, an era too (`ค.ศ.` in Thailand);
  - the Format Cells dialog's preview shows its sample as the grid does;
  - Sort (the ribbon, the menu, the assistant's `sortRange`) and `GROUPBY` have one order of texts: the
    region's language, digits by their number (`item 2` before `item 10`)
    (`@gladoffice/xlsx-gateway/glad/text-order`, set by `useRegionFormats`): `follows the Region's
language`, `sort orders text as the assistant does, in the Region's language`, `GROUPBY orders its
keys as Sort does`, `texts sort in the Region's language, in English without one`. The CLI's and the
    MCP server's `sortRange` takes the computer's region, whatever ran before in the process: `sortRange
keeps the computer's order after a conversion's region and after a DOM`;
  - `convert xlsx→csv --formatted` writes a formula the file stores without a value by its
    format, as the grid shows it (without `--formatted` the CLI writes values: conversions.md,
    Workbook to CSV values). Each conversion has its own asynchronous Region scope. Concurrent
    MCP commands keep their own formats. Sort order remains module-wide and conversions leave it alone;
  - Save as CSV (Export, Save, Save As, the agent's CSV and `convert xlsx→csv`;
    `regionCsvDelimiter` in `@gladoffice/sheets-core/csv-field`) separates fields with a
    semicolon where the region's decimal is a comma, as Excel does there, else with a comma
    (owner decision, 2026-12-09). A semicolon CSV leaves a decimal `1,5` bare and quotes a
    tab and a comma that is no decimal one (`"Smith, J."`, `"1,2,3"`), so a one-column file
    reopens whole; a TSV keeps the tab;
  - copied text is the text the grid shows (owner decision, 2026-12-09, as Excel): a General
    number in the region's separators (`1,5`), a formatted one as its format draws it, also
    for a selection too large to load, read straight from the file (the 1904 date system
    taken into account).

  **Typed values and CSV files (phase 3).** One strict reader,
  `@gladoffice/sheets-core/region-input` (`regionValue`; its numbers and money are
  `@gladoffice/platform/region-number`, which the chart tables share), reads a whole text as
  the region writes it, or not at all:
  - a number: `-`, digits with the region's group separator only between groups of three
    (`1.234,5`, never `192.168.1.1` or `1.5` in Germany), the region's decimal separator, an
    exponent; where the region writes them (India, Bangladesh, Nepal), it may have groups
    of two before the last three digits (`1,23,456`); a typed one may end in `%`, also after a space (`12,5 %`), and may begin with `+`
    unless spaces group it (`+33 123 456` is a telephone number). A space-like group separator accepts any space, the
    Swiss `’` also `'`. A CSV's `+`, a leading `0` (`007`) and integers past 15 digits are not read;
  - a date: day, month and year in the order of the region's short date, split by `.`, `/` or
    `-` (`9.3.2016`, `09/03/16`), or year first with four digits (`2016-03-09`; day before month only where the short date
    has it so, `yyyy-dd-mm` in Kyrgyzstan); two-digit
    years are 1930–2029. Typing and CSV accept the short date's literal word after the year
    with or without a space (`9.3.2016 г.` in Bulgaria). The cell takes the unchanged short date
    (format 14). A typed date may
    leave out the year (`9.3`, `9/3` in Britain: this year, format `d-mmm`, in Chinese, Japanese and Korean regions the month and day in words) or the day (`1/2024`:
    the first of the month, format `m/yyyy`), and may end in a
    24-hour time (`9.3.2016 14:30`) or a 12-hour time (`9.3.2016 2:30 PM`, hours 1–12,
    English or regional AM/PM after a space, including no-break and narrow no-break spaces).
    The value keeps seconds. The cell takes the region's short date with `hh:mm`, which Save writes as
    format 22;
  - typed (Univer reads none of them) and in a CSV, in every region, en-US too: an amount with a
    currency sign or code before or after it (`$5.50`, `5,50 €`; the cell takes the sign in
    its format, `#,##0.00 "€"`), full-width digits and marks as their half-width forms, and a
    date in words where the region writes it so (China, Taiwan, Hong Kong and Japan: year, month
    and day, year and month or month and day with U+5E74, U+6708 and U+65E5; Korea with its own
    words), both only when typed (`a typed date in Chinese, Japanese or Korean is a date in its
region`, `typed full-width digits and marks are read as their half-width forms, in every region`);
    a number in brackets as a negative one (`(1,234)`, shown in
    brackets), the two as an accounting format draws them (`$ (1,234.50)`, `-   5,50 €`), and
    hours over 24 (`25:30`, `25:30:15`: format `[h]:mm`, `[h]:mm:ss`). Letters count as a sign only when they are a currency's (`CHF`, `kr`, `zł`).

  A formula typed with an input method's full-width signs, digits and letters is read in every
  region and language as its half-width form (`halfWidthFormula`,
  `@gladoffice/sheets-core/typed-formula`), as Excel does; texts in quotes, sheet names in quotes,
  table columns and names that are not all full-width Latin stay as typed, and a text the formula
  reader refuses (a line of full-width equals signs) stays a text (`a formula typed with full-width signs is a
formula, a line of them a text`).

  Typing (`apps/sheets/src/renderer/region-typing.ts`; in en-US only the amounts above, the
  rest stays Univer's own reading): the cell editor and the formula bar show a number with the
  region's decimal separator (`1,5`, a percent `150,5%`), and Enter reads the text with
  `regionValue` before Univer does. Of the texts the reader declines, Univer's en-US reader gets only those every
  region reads alike (`sameEverywhere`): digits alone, with a sign, an exponent or a percent
  (`007`, `5 %`), a time (`14:30`), a month with its four-digit year (`2024-05`), and a month in
  words (`May 5, 2024`; not with two short numbers, `24 May 05`, where the region's date starts
  with the year). Whatever else Univer would read (`1.5`, `01-05-24` in Japan, `1 5 2024`) stays text (a typed `007` or `+49` becomes 7 or 49, as in Excel and in en-US). In every
  region a text for a cell that shows the Text format, its own or its row's or column's, stays
  that text (`1.10`, `1/2`, `007`, `TRUE`, `=1+2`, as in Excel); `regionTypedCell` holds this rule for typing, a paste, Text
  to Columns, Replace and the agent alike; rich text Univer keeps as text (a superscript `10²`, a link, two paragraphs)
  is left to it; formulas keep en-US syntax (`=1.5*2`); a date in a
  1904 date system workbook is 1,462 days less.

  Text that arrives in other ways is read as if it were typed, by the same
  `regionTypedCell`:
  - a paste from outside, plain text or HTML (`region-paste.ts`). A single value or a block
    of tab-separated rows reopens with the types the grid used to calculate, including
    numbers in General or decimal formats and leading zeros in Text
    (`Tab-separated numbers pasted from plain text reopen as numbers`). Ribbon and keyboard paste
    keep empty cells at either end of the block. A cell in double quotes, as Excel and Google
    Sheets write one with a line break, a tab or a quote, is one cell without them, also alone (`"Hello"` pastes as
    Hello, as [reported of Excel](https://www.libreoffice.org/bugzilla/show_bug.cgi?id=66483)) (`copiedRows`;
    `a quoted cell of plain text keeps its line breaks, tabs and quotes`). Excel's HTML number format
    takes precedence over the destination's numeric format (`00123` with `00000` keeps its zeros
    even over `0.00`). Where regions read the text differently, Sheets uses the format outside
    en-US only when it reproduces the pasted text (`1,5 kg`). A date is read in the Region's
    order, else in its format's (`mm-dd-yyyy`). A cell of an Excel Text column stays text and brings the Text format
    (Paste Values and Paste Formula: only to a cell without a number format, and `=1+2` stays a text; Paste Formats: the format alone). A text cell
    marked by Google Sheets (`data-sheets-value` of type 2), which LibreOffice (seen in 26.2) writes
    too, stays text in the cell's own format; their Text format (`data-sheets-numberformat` 1,
    `sdnum` with `@`) comes along as Excel's does. A cell or column formatted as Text keeps
    the text, Paste Values keeps the cell's own format, and one
    Undo restores everything. Cells copied inside GladOffice keep their values and types, also into
    another workbook: a text that would be read as something else is copied with Google Sheets' mark
    (`a text copied into another workbook stays text, whatever it looks like`, `table-paste.test.ts`);
  - the fields of Text to Columns, on the ribbon and in the agent's op;
  - a text that Find and Replace leaves, in loaded and unloaded cells (these by the format of
    this session, else the file's, else the row's or column's); a number stays a number;
  - a text the agent's `find_replace` leaves, in a small range and a large one. These
    three also read what only Univer reads of typing (`1,234` and `12%` in en-US, `12:30`), by `typedText` (`text-to-columns.ts`).

  The texts of the assistant's `set_cell` and `set_range` are no typing: they are read as en-US in every
  Region, so that one batch gives one workbook everywhere: `1.5` is a number and `1,5` a text also in
  Germany (decision 2026-12-31). Acceptance: `the assistant's texts are read alike in every region`
  (`apps/sheets/tests/agent-texts-region.test.ts`).

  Acceptance: `plain text keeps empty edge cells with Paste and the keyboard`,
  `plain text reopens with the values used by SUM`,
  `a column pasted in Germany is read as Germany writes it`, `cells copied inside
GladOffice keep their values`, `cells of Excel's Text columns stay text and keep the format`,
  `text cells of Google Sheets and LibreOffice stay text, their numbers numbers`,
  `the Text format of Google Sheets and LibreOffice comes along`,
  `a number Excel's format draws in the Region keeps that format`,
  `a text in a column formatted as Text stays text, whatever it looks like`, `a date with hyphens
is read in the Region's order, or its Excel format's` (`apps/sheets/tests/region-paste.test.ts`), `reads each field
by the Region` (`text-to-columns.test.ts`), `an unloaded cell is read by the Region`,
  `an unloaded cell formatted as Text stays text`,
  `letters that grow in lower case do not shift the replacement` (`lazy-find.test.ts`),
  `the assistant's replace reads 1,5 as the Region does` (`editor-ops-data.test.ts`).

  CSV (the engine's `open_csv`, the app and `convert` alike, in every region; decision
  2026-12-25 for en-US): the delimiter is
  found by the CSV delimiter rule below. Each field, quoted or not (a comma CSV quotes
  `"1,5"`, as Excel does), is then read by the region's reader (the engine's
  `CsvRegion`, the same rules without a missing year or time after a date); everything else stays text. In en-US a
  date stays text too (`3/9/2016`), unless the file's decimal is chosen by hand or the caller names
  US: with `convert --region US` (MCP `convert`'s `region`) `12/31/2026` is a date.
  Money, numbers in brackets, percents (`12%`, `(12%)`; not `+5%`) and times (`25:30`; also `8:30`, format `h:mm`, so a column of hours is
  read whole) are read by `csvAmount` (`region-input.ts`) alone:
  `regionCsvReading` (`@gladoffice/sheets-core/csv-amounts`) hands the engine each such field of the text with
  its value and cell style. An untouched one is saved as the file has it; its
  format shows every decimal of the field (`£1.859`), so a cell moved as a value keeps its number, and
  one with an exponent (`(1e5)`, `1e-5%`) stays text. A whole field `(1)` or `(555)` is a negative
  number, as in Excel; a time with AM or PM (`8:30 AM`) stays text.
  Dates take format 14 (the CSV
  skeleton's second cell style), a grouped number `#,##0` or `#,##0.00` (the third and fourth;
  General past two decimals or with an exponent, as these would hide digits), an amount its own format in a style after them. The row limit and the cell limit work as before.
  A JSON table is read as before. Data › From Text/CSV reads the same way into the open
  sheet: the same delimiter rule, and each field goes
  through `regionValue`; a date takes the region's short date (1,462 days less in a 1904
  date system workbook). In every region, en-US too, a field that is no number (spaces around
  one do not count) is written as text, so `02134` and a 20-digit number keep every digit.

  The edit journal keeps what these reads give: a text value stays text after the window
  reloads, in fallback recalculation and on Save (`007`, `1.5`). A format taken off a cell
  (Univer's `remove.numfmt`: an Undo, or General chosen) saves as the format the grid then
  shows, the cell's row or column format, else General, never the file's format under it (a
  file's `0.00` cell set to General saves General); an Undo that puts a file's format back
  saves that format. Acceptance (`apps/sheets/tests/numfmt-journal.test.ts`): `General chosen
on a file's formatted cell saves General`, `an Undo of a format on a file's formatted cell
saves the file's format`, `a format taken off a cell in a formatted column saves the column's`.

  **CSV delimiter (owner decision, 2026-12-08).** One rule, in every region, written once per
  engine and kept in step by one case table that both test suites read
  (`packages/xlsx-gateway/tests/fixtures/csv-delimiters.json`): `csvDelimiter`
  (`@gladoffice/xlsx-gateway/glad/csv-import`; Data › From Text/CSV, the CLI) and the
  engine's `resolve` (`csv_import.rs`; every opened CSV). It looks at the first 20 non-blank
  lines (of the first 64 Ki characters; a lone CR ends a line too) and counts only characters
  outside quotes, the lines of a quoted field that spans several counting as one record:
  1. a `sep=` first line names the delimiter (ended by CRLF, LF or a lone CR, in both engines);
  2. a tab on at least half of the lines, and on no fewer lines than a comma: tab;
  3. else a semicolon on at least half of the lines, and on no fewer lines than a comma
     (`1,50;1,79`, `1,5;2`): semicolon;
  4. else the comma, also where the region's decimal is a comma (`1,2,3` is three columns in
     Germany). One exception: when no line holds more than one comma and every comma sits
     between two digits (`1,5`, a column of prices with `2` among them), a region whose
     decimal is a comma finds the file **ambiguous** and opens it as one column of decimals
     (the semicolon, Excel's list separator there). Elsewhere it splits at the comma and is
     not ambiguous: the other reading could only hold text there, as the region reads no
     decimal comma, so en-US is unchanged.
     The prose guard (a one-field first row over ragged rows stays one column) applies after it,
     as before. The result is `{ delimiter, ambiguous, alternative }`; `alternative` is the other
     reading of an ambiguous file. A `.tsv` pins the tab and a JSON table the comma.

  An ambiguous open in the app shows, once the grid shows the file, the editor's notice (its
  toast, shown 20 s like the
  `.gladsheet` review notice), with one button that reopens the same file the other way:
  "Opened with commas as decimal marks." with **Open with commas as separators** (a file also
  cut at a sheet's edge says both in that one toast, as an error). The delimiter can
  also be chosen by hand in one small dialog, **Delimiter** (Automatic, Comma, Semicolon, Tab;
  the shared Select): Data › From Text/CSV asks it before the file picker, and **Reopen as…**
  in Data › Get Data (enabled on a tab opened from a CSV or TSV file) asks it, starting at the
  delimiter the tab opened with (Automatic when a `sep=` line named another character) and the
  decimal chosen for it (Automatic when none was), and reopens the file
  that way. Data › From Text/CSV of a `.tsv` file splits at the tab. A reopen replaces the tab's
  content: after an edit it asks first, with the shell's confirm. The CLI takes the same
  choice: `convert --delimiter auto|comma|semicolon|tab` for csv→xlsx (MCP `convert`'s
  `delimiter`) and `sheet --delimiter` for a `.csv` it reads; the in-app agent opens no CSV. A `.csv`
  the CLI reads is a workbook renamed only when it starts with a ZIP header (`PK` and bytes 3, 4);
  other text, `PKG,Qty` too, is a CSV. The rule parses a `;` or tab file once to apply the prose
  guard; Data › From Text/CSV and the CLI keep those rows (`parseCsvAuto`) instead of parsing again.
  Sheets' own CSV (Export, Save, Save As and the CLI's xlsx→csv; one writer, `csvField` in
  `@gladoffice/sheets-core/csv-field`) quotes a field that holds a comma, a semicolon, a tab,
  a quote or a line break, so the rule reads it back as written: `"ACME;Ltd",3` (Excel
  leaves the semicolon bare, and the rule would split there). A semicolon CSV (a
  decimal-comma region, Region formats above) quotes a semicolon, a tab, a quote, a line break
  and a comma that is not between two digits. A TSV quotes only tabs, quotes
  and line breaks (a `.tsv` pins the tab). A reopen that discards the tab's edits leaves the
  tab saved when nothing was saved since it opened, as the document is its file again
  (`EditorContext.onReverted`; shell.md, Save state); Document properties chosen count as an
  edit for its question.
  Acceptance (unit): `the delimiter follows the shared case table`
  (`packages/xlsx-gateway/tests/csv-delimiters.test.ts`; Rust
  `the_delimiter_follows_the_shared_case_table`), `region_csv_splits_integers_at_the_comma`
  (Rust), `an ambiguous CSV opens with a notice that reopens it the other way`
  (`apps/sheets/tests/csv-delimiter.test.ts`), `a reopen after an edit asks first`
  (`web-bridge.test.ts`), `a reopen that discards the edits leaves the tab saved`
  (`web-bridge.test.ts`), `a semicolon in a text is quoted, so the CSV reopens in its columns`
  (`apps/sheets/tests/csv-export.test.ts`; the shared case table),
  `From Text/CSV takes the chosen delimiter`
  (`ribbon-home-insert.test.ts`), `From Text/CSV parses a semicolon file once`
  (`apps/sheets/tests/region-typing.test.ts`), `Reopen as… starts at the tab's delimiter and decimal`
  (`apps/sheets/tests/csv-delimiter-dialog.test.ts`), `sheet read takes a CSV that starts with PK for text`
  (`packages/cli/tests/csv-open.test.ts`), `convert --delimiter pins the CSV delimiter`
  (`packages/cli/tests/convert-region.test.ts`); E2E `an ambiguous CSV reopens the other way
from its notice` (`e2e/web/sheets-csv-delimiter.spec.ts`).

  **CSV decimal separator (owner decision, 2026-12-08).** The Delimiter dialog has a second
  Select, **Decimal separator** (Automatic, Point, Comma), as Excel's text import has under
  Advanced…; From Text/CSV starts it at Automatic, Reopen as… at the tab's choice. Automatic reads the fields by the Region, as above.
  Point or Comma reads them by the Region with that decimal and the other mark as the group
  separator (Comma: `1.234,5` is 1234.5; Point: `1,234.5`), the Region's short date kept; a
  choice equal to the Region's decimal is Automatic, so Point in en-US reads as before. The
  delimiter rule takes the chosen decimal as the region's (Comma: a column of `1,5` is
  ambiguous). Both readers take it: the engine through the marks it is given
  (`regionCsvMarks(decimal)`, `CsvRegion`) and Data › From Text/CSV (`csvImportValues`,
  `regionCsvFormats(decimal)`); one case table, which both test suites read, keeps them in step
  (`apps/sheets/tests/fixtures/csv-decimals.json`).

  The reverse notice: where the decimal read is a point (Automatic in a point region), a file
  the rule splits at the semicolon whose commas outside quotes all sit between two digits
  (`1,5;2,25`) is found to have **comma decimals** (the rule's `commaDecimals`). Its open shows
  the same notice, "The numbers in this file look like they use commas as decimal marks." with
  **Reopen with comma decimals**, which reopens the file at the same delimiter with Comma. A
  decimal chosen by hand never shows it. The CLI takes the same choice: `convert --decimal
auto|point|comma` for csv→xlsx (MCP `convert`'s `decimal`) and `sheet --decimal` for a `.csv`
  it reads, and `create --from x.csv --decimal auto|point|comma` reads as `convert` does
  (conversions.md).
  Acceptance (unit): `the decimal follows the shared case table`
  (`apps/sheets/tests/csv-decimal.test.ts`; Rust `the_decimal_follows_the_shared_case_table`),
  `a semicolon CSV with comma decimals offers to reopen with comma decimals`
  (`apps/sheets/tests/csv-delimiter.test.ts`), `From Text/CSV takes the chosen delimiter`
  (`ribbon-home-insert.test.ts`, the decimal too), `convert --decimal reads the chosen decimal`
  (`packages/cli/tests/convert-region.test.ts`); the delimiter table holds the `commaDecimals`
  cases.

  Not region-dependent: formulas.
  **Charts** write their axes, data labels, data tables and categories as the cells beside them
  do (decision 2026-12-31): the Region's decimal and group separators and month names, and its short
  date for the codes Excel caches for formats 14 and 22 (`m/d/yyyy`, `m/d/yyyy h:mm`). A category
  that is text stays as written. Print, PDF and pictures clone the chart on the screen, so they
  show the same; the file keeps its codes and numbers. Docs' and Slides' charts are not concerned.
  Acceptance (unit, `apps/sheets/tests/chart-region.test.ts`): `a chart's axis, labels and
categories follow the Region`, `a chart in en-US is as before`, `text categories stay as written`.
  Dates in a chart count from the workbook's epoch, 1904 too (`a %s of a 1904 workbook shows the
dates of its cells`). A chart inserted from cells whose categories are all numbers has the number
  format of the first of them at once, as Excel takes it, in the editor, by its assistant and by the
  CLI, and is saved with numbers for them (`c:numRef`), not text. A chart keeps that format until
  the file is opened again; its axis is linked to the cells, so it then has theirs, as in Excel. An
  edit of the data or of the series keeps the numbers and their format, a blank category stays a gap,
  and a text such as "0012" is saved as text. Acceptance (unit): `a chart of dates has the format of its cells before it
is saved` (`apps/sheets/tests/ribbon-home-insert.test.ts`), `have the format of their first cell
when they are numbers`, `are saved as numbers with that format, and as text once one is text`,
  `keep their numbers and format through an edit`
  (`packages/xlsx-gateway/tests/chart-values.test.ts`), `addChart over dates saves them as numbers,
in the format of their cells` (`packages/cli/tests/xlsx-chart-series.test.ts`).
  Acceptance (Rust) `region_csv_reads_the_word_after_the_year`,
  (unit, `packages/sheets-core/tests/region-input.test.ts`)
  `only the short date’s word may follow the year`, `a typed date accepts English and regional AM and PM`,
  `India groups by two before the last three digits`, `the region reads
numbers and dates as it writes them`, `Mexico reads a decimal point`, `en-US reads no typed plain number and no date`,
  `a typed date may end in a time`;
  (`apps/sheets/tests/region-typing.test.ts`) `a typed value is read as the Region writes it`,
  `a text typed into a column formatted as Text stays text`, `no region reads a date or a number
in the order or marks of another`,
  `the editor shows a number with the Region's decimal separator`, `styled rich text is left
to Univer`,
  `Data From Text/CSV reads by the Region`; (`apps/sheets/tests/edit-journal.test.ts`)
  `keeps a text 1.5 text in recalculation`, `keeps rich text text in recalculation`,
  `leaves no date format on Save after a typed date is undone`, `leaves no date format on Save
after an undo removes it with remove.numfmt`, `leaves no pending edit after an undo removes a
format-only edit`;
  (`apps/sheets/tests/journal-overlay.test.ts`) `keeps a text 007 text after a reload and on
Save`; (Rust,
  `csv_import_tests.rs`) `region_csv_reads_numbers_and_dates_and_keeps_the_rest_text`,
  `region_csv_does_not_split_at_a_decimal_comma`, `region_csv_takes_the_amounts_it_is_given`;
  (`packages/sheets-core/tests/csv-amounts.test.ts`) `money and brackets of a CSV are looked up as
typing reads them`, `a percent of a CSV is looked up, with every decimal in its format`, `times of a CSV are looked up below 24 hours too`, `an amount keeps every decimal of its field in its format, or stays text`, `en-US looks amounts up as every region does, and its dates stay text`;
  (Rust) `region_csv_keeps_the_groups_of_a_number_in_its_style`;
  (`apps/sheets/tests/csv-save-live.test.ts`) `an amount opens as a number in its format, and is
saved as the file has it`, `en-US opens amounts as numbers too, and an untouched field is saved as the file has it`, `an amount moved as a value keeps every decimal`, `hours open as times, and are saved as the file has them`;
  (`apps/sheets/tests/delimited-save-live.test.ts`) `a format the CSV opened with needs no warning, one set since does`;
  (`packages/cli/tests/convert-region.test.ts`) `convert --region reads a CSV as that region
writes it`, `--region US reads a CSV as the United States write it, no region leaves its dates
text`, `a CSV read without a region has the numbers en-US writes`; E2E `e2e/web/sheets-region.spec.ts`.
  Acceptance (unit, `packages/sheets-core/tests/region-formats.test.ts`):
  `a region brings its long date, time and separators`, `en-US stays the default`,
  `a region numfmt does not know takes its names from Intl`, `a/p shows a or p in every
region`; (`apps/sheets/tests/numfmt-dialog.test.ts`) `the preview shows the Region's
separators`; (`packages/cli/tests/convert-region.test.ts`) `convert --region writes an
uncached formula by its format`, `concurrent conversions keep their own regions`, `a German
CSV and a US HTML converted at once keep their own regions`, `sheet read keeps en-US during a German conversion`;
  (`apps/sheets/tests/region-display.test.ts`) `the grid's formatter and the engine take the
Region`, `a German grid shows the workbook’s number, short date and currency`;
  (`packages/cli/tests/convert-region.test.ts`) `convert --region shows dates and
numbers as that region does`. The owner decisions of 2026-12-09: (`region-formats.test.ts`)
  `the group separator is Intl's where only it differs from numfmt's`;
  (`apps/sheets/tests/csv-export.test.ts`) `Save as CSV writes semicolons where the decimal is
a comma, and the file reopens`, `Save as CSV and the agent's CSV take the Region's delimiter;
TSV keeps the tab`, and `convert --region shows dates and numbers as that region does` above;
  (`apps/sheets/tests/clipboard-tsv.test.ts`) `a copied General number is the text the grid
shows in the Region`; (`apps/sheets/tests/copy-materialize.test.ts`) `a copy past the
full-load budget takes the text the grid shows in the Region`.

- **Typed width (2026-12-24):** a number or date typed into a column nobody gave a width widens
  the column until it shows, and one Undo takes back both (Excel does so; its details here are
  from the standard and from memory, not yet compared with Excel). Under General only the
  whole part counts, in at most 11 characters, as decimals are rounded to the column. The width
  only grows. A column whose width was set by hand keeps it, and so does one that gets text, a
  formula, a paste, a fill or an edit of the assistant; a merged, wrapped, turned or shrunk cell
  widens none, and a hidden column stays as it is. The width is in whole points, as the reader
  gives a width back, so what shows whole does so after reopening. The file gets it with `bestFit`
  beside `customWidth`, as Excel writes it (ISO/IEC 29500-1, 18.3.1.13); a column read with
  `bestFit`, or with a width but no `customWidth`, may still grow. A width moves no cell: a table
  made in the session is saved beside it, on a new sheet too. After rows or columns move, the second
  save phase finds the table's sheet by its position in the saved tab order (`browser-save-snapshot.test.ts`:
  `a table on a new sheet is saved at once beside a column width, held only by moved lines`).
  Acceptance (`typed-width.test.ts`): `what shows shows after reopening, digits of %i pixels`,
  `a hidden column and a cell shrunk to its column stay as they are`,
  `a typed date widens the column nobody set, in one Undo step with it`,
  `the format Univer sets beside the date counts`,
  `a text read as a date at priority %f widens it`,
  `a long number widens it to eleven characters at most, decimals are rounded instead`,
  `text, a formula and a paste leave it, and so does a column whose width was set`,
  `Ctrl+Enter widens each filled column, a merged cell none`,
  `the file says the width was fitted, and the reader hands that on`.
- **Selection past the edge (2026-12-26):** when rows or columns leave a sheet, as with the Undo of
  an insertion, a selection that reached past the new edge ends at it, and an active cell that is
  gone moves to the last row or column. Before, reading such a selection threw while the App drew
  and the grid was lost. Acceptance (`selection-in-sheet.test.ts`):
  The formula bar follows the active cell even when its address stays the same
  (`the formula bar follows the active cell after deleting a %s and undoing`).
  `a whole row selected after an inserted column stays in the sheet after Undo`,
  `a whole column selected after an inserted row stays in the sheet after Undo`,
  `a selected line that Undo takes away gives way to the last one, its active cell too`,
  `the selection of a sheet that is not shown is brought back too, and it stays so`,
  `a merged cell at the edge stays selected whole after Undo`.
- **Phase 7:**
  - Imported `aboveAverage` conditional formats compare numeric cells against the
    range mean, offset by `stdDev` population standard deviations when requested;
    `aboveAverage` chooses the direction and `equalAverage` includes equality.
    Without a deviation the rule reopens in the Average controls.
    Acceptance: `imports_excel_above_average_attributes`,
    `highlights the same above-average and below-standard-deviation cells as Excel`.
  - The toolbar, menus, dialogs and status bar move to Svelte. Univer stays as the grid
    engine.
- **Formats and output (to do, Claude; parity with Excel, user decision 2026-10-10):**
  - Open and Save As `.xlsm` (the same OOXML package; `vbaProject.bin` is kept as it is,
    macros never run), `.xls`, `.ods`, `.csv` and `.tsv` (the active sheet; Save As
    asks before writing a format that keeps only values). xls and ods go through a
    format converter; what it cannot carry is listed, as with PowerPoint import.
    As built (2026-11-12): every workbook's Save as type lists its package format, then
    GladOffice Spreadsheet (`.gladsheet`) and, where the shell can write folders, its
    folder form (2026-11-24), then JSON, CSV and TSV (a text file's own format first),
    each with the lossy caution, then xls and ods where the converter writes them; Save as CSV/TSV/JSON asks first with the
    loss warning below. Acceptance (`apps/sheets/tests/web-bridge.test.ts`): `a workbook
saves as CSV and TSV through Save As, asking first what the format loses`.
    Save As CSV, TSV or JSON from a workbook in another format writes a copy, and the
    tab keeps its workbook, its sheets, name, format, unsaved state and undo history
    (owner decision, 2026-11-13; [shell.md](../shell.md), Save as type › A workbook keeps
    its sheets); a later Save writes the workbook's own format again. Acceptance:
    `the text types are copies unless they are the workbook's own format`
    (`apps/sheets/tests/web-bridge.test.ts`), `a Save As CSV writes a copy and the tab
keeps both sheets and its xlsx` (`e2e/web/sheets-csv-save.spec.ts`).
  - **`.gladsheet`** (owner decision, 2026-11-24): the git-friendly workbook, a codec at
    the package boundary ([gladsheet.md](../gladsheet.md), Sheets editor). It opens as the
    Excel package it holds (the codec is a lazy module, `apps/sheets/src/web/gladsheet-format.ts`),
    after `checkGladsheet`: an error refuses it with its entry and line, review issues
    show a notice naming at most eight cells (an info toast and the status line). It saves
    as `.gladsheet` again with the files it opened or last saved as `previous` and
    `reviewed` (not for a recovery copy). Save As lists it always (full fidelity: from another
    format a copy, shell.md › Save as type) and its folder form where folders can be written.
    Acceptance (`apps/sheets/tests/gladsheet-bridge.test.ts`): `a .gladsheet opens in
Sheets`, `saving a .gladsheet carries the row ids of the opened file`, `Save As
.gladsheet writes a file that opens and saves with its ids`, `a .gladsheet the check refuses does not
open, named with its file and line`, `opening a merged .gladsheet shows the review
notice`, `names at most eight cells, then how many more`; E2E
    `e2e/web/sheets-gladsheet.spec.ts`.
  - Export CSV, TSV and PDF; Print with the Page Layout settings (print area, titles,
    scaling, headers and footers, gridlines, headings), built from the existing
    `print-html.ts` page.
  - Insert › Screenshot through the browser's screen capture.
  - First step (done): xlsm opens and saves as xlsm; xls, xlsb and ods open
    as new xlsx copies (the engine's own converter: values, formulas, date formats, defined names and hidden sheets, a
    formula with a name that cannot be read (a name two sheets have; in an xls also one with an
    array constant or a relative reference) keeping its value; of
    an xls also its cell formats, column widths, row heights, merged cells and pictures, of
    an ods the same without pictures, with the page's margins, header and footer), so the first save asks where and the original stays as it is. `.csv`
    opens in Sheets, not Code & Text. (Where the
    office converter writes them, xls and ods now open as themselves; below.)
  - Acceptance: `xls opens as a converted workbook that saves as xlsx`,
    `ods opens as a converted workbook that saves as xlsx`, `csv and tsv open as
workbooks`, `xlsm opens and keeps its macros on save`.
  - **Cell writes.** In every workbook, a write that names no value (a style, a number format)
    changes neither the cell's value nor its type: a bold text `007` stays text. A write of a plain
    value removes the rich text the cell had. Both hold in one place, Univer's `set-range-values`
    mutation, which every write, undo and redo ends in (`cell-write-rule.ts`); a caller adds nothing.
    A cell pasted without a number format takes the covered cell's format away in the file too (`a cell
pasted without a number format takes the format of the cell it covers away`, `edit-journal.test.ts`).
    A style edit also preserves the file's `quotePrefix` (`restyling quoted text keeps its apostrophe`).
    Undo of an edit, the first or a later one, leaves the file's own style and what the edits
    before it set. Saving the grid's resolved colours would detach them from the theme
    (`undo-steps.test.ts`, `Undo of a value keeps the file's theme colour`, `Undo of formatting
keeps the file's theme colour`, `Undo of the later edits of a cell keeps the file's theme colour,
and what the first set`).
    Undo and Redo of a style, Clear Formats too, leave the formulas under it calculating
    (`style-replay-undo.ts`; `taken-format.test.ts`, `a formula goes on calculating after Redo of …`).
    - **Line breaks.** A value with line breaks in a cell that does not wrap is kept as the plain
      value: the grid and print draw it on one line, as Excel does, and on its own lines once the
      cell wraps. The cell editor shows its lines, and an edit keeps the other lines
      (`multiline-text.ts`). Partly formatted text of an .xlsx in such a cell is held as a
      document with its lines, beside its value; only the drawn cell joins them, so an edit and
      Replace keep the breaks and the formatting (`partly-formatted-lines.test.ts`). Text typed
      with Alt+Enter still shows its lines without Wrap, which Excel would turn on.
    - **Closing the cell editor without a change never changes the cell** (`untouched-edit.ts`):
      F2 and Enter on the text `007` leave it text, in the cell and in the formula bar. What counts
      is whether anything was typed, not whether the text differs: `100` typed over the text `100`
      is a number, and so is the text typed, deleted and typed again. Ctrl+Enter without a change
      fills the selection with the cell as it is, as in Excel (a patch to `@univerjs/sheets-ui`).
      A formula is not covered: Univer already leaves an unchanged one alone.
    - Ctrl+Enter copies relative references from the edited cell across all selected ranges
      and keeps absolute references fixed (`cell-editor-live.test.ts`: `Ctrl+Enter offsets formulas from the active cell across visible selections in one Undo step`).
    - **Ctrl+Enter leaves the rows a filter hides as they are** (2026-12-26, `cell-entry.ts`), as
      Delete, Ctrl+D and a paste do, and as Excel does; it overwrote them without a word
      (`cell-editor-live.test.ts`: `fills the rows that show and leaves the others, in one Undo step`,
      `a write of a program over the range fills every row`).
    - Acceptance (`apps/sheets/tests/cell-writes-live.test.ts`): `a write that names no value
changes neither value nor type`, `a plain value replaces rich text`, `text with line breaks draws on
one line, and on its own lines once it wraps`; (`cell-editor-live.test.ts`) `closing the cell editor
without a change never changes the cell`, `an edit in the cell editor`;
      (`sheets-csv-save.spec.ts`) `a cell keeps its text and line breaks through Enter without
typing, Ctrl+Enter and Replace All`.
  - **Fill.** Copy Cells repeats the original block in order, even after Series.
    A partial repeat up or left takes the end of the block. Each formula shifts from its own source cell.
    In all four directions, Copy Cells and Series skip filtered rows in both ranges and include
    manually hidden rows (`Fill skips filtered rows but counts hidden rows`,
    `Dragging the fill handle upwards skips filtered rows and saves shifted formulas`).
    Acceptance (`table-paste.test.ts`) includes `Fill upwards shifts relative references`,
    `Fill left shifts each formula to its destination` and
    `Copy Cells after Series upwards repeats the original values`.
  - **Formats a formula takes over** (`taken-format.ts`). A formula typed, filled or pasted into a
    cell without a number format shows the format its result brings (`=A1` over `$12.50`), and the
    save writes that format into the cell, as Excel does when the formula is entered. Arithmetic
    brings none in the grid (`=A1*2` shows 25, where Excel takes the currency over too). The cell's
    own format, its row's or column's, and one chosen for the formula later, General too, stay, and
    so does the General that Clear Formats leaves. Undo of the formula takes the format away with it
    and leaves a General chosen before. Undo of Paste Formats or Clear Formats over a formula gives
    the save the style from before it, not the General that they left. A file's formula nobody edited is saved as it is, whatever
    the grid shows. Acceptance
    (`apps/sheets/tests/taken-format.test.ts`): `a formula typed, filled or pasted is saved in the
format it shows`, `Undo takes the format away, Redo brings it again`, `a format somebody chose is
never replaced`, `Undo of a formula leaves the General chosen before it`, `Clear Formats lasts
through a calculation, and Undo of it brings the format back`, `a file's own formula nobody edited stays as it is`.
  - **Moving cells in a large workbook** (2027-01-01). Of a workbook over 50,000 cells
    (`FORMULA_MODE_MAX_CELLS`) the grid has a part, without live formulas. Sort, a drag of cells,
    Insert and Delete Cells, a move of rows, Text to Columns, Remove Duplicates and Subtotal need
    all of it, so they offer Load all as Filter does (`offerFullLoad`), up to 250,000 cells
    (`FULL_LOAD_MAX_CELLS`). Loaded, a workbook in which nothing computes (no formula in a cell, a
    defined name, a conditional format or a validation) is one like a small one: `formulaMode`
    turns on at the end of the load (`preload.ts`), and these commands, PivotTables and Goal Seek
    work. One with formulas, or with a sheet deleted before the load (Undo may bring formulas
    back), stays closed to them and says so, without an offer to load where its formulas are known.
    The assistant meets the same gates (`wholeGridFailure`) and is told how the person loads the
    workbook. After a load that failed they offer it again.
    Load all reads every place of the sheet as it stands, rows and columns inserted since the
    opening too, by the mapping the scrolled view uses (`readSheetRangeMapped`). Empty rows and
    columns deleted past the file's last ones take none of its own (`lazySheetScreenExtent`).
    One rule for Undo and Redo, whatever they change, in a workbook of any size: a step made while
    the grid had a part of the workbook knows only that part. So an Undo or Redo of one in the
    whole grid, and of any step while a load runs, has Load all read the file again
    (`sheet-listeners.ts`). The history stays.
    Measured in Chromium on a development server (2027-01-01; a CSV of 5 columns, the limit lifted
    for the two larger): 250,000, 500,000 and 1,000,000 cells load in 8.1 (2.6 in a later run), 5.2
    and 10.8 s and sort in 0.5, 0.5 and 1.3 s (on the screen after 1.0, 0.8 and 2.0 s); the
    renderer process has at most about 0.8, 1.1 and 1.3 GB. An Undo that reads 250,000 cells again
    has them after about 2.4 s. A workbook of 5,000 rows with a formula in each sorts in 0.3 s, and
    scrolls and takes edits after it as before (`fileCellFinder` turns the moves round once).
    Acceptance (unit, `apps/sheets/tests/large-sort.test.ts`): `a large CSV is sorted after Load
all, by numbers, dates and texts, and saved with its own fields`, `cells of a large CSV are dragged,
inserted and deleted, and rows moved, after Load all`, `rows and columns deleted before Load all come
back whole with Undo after it`, `Undo and Redo of what came before or during a full load never leave
cells blank`, `a sheet deleted before Load all comes back whole with Undo after it` (and `the sheet of
a formula deleted before Load all computes again after Undo`), `empty rows and columns deleted
beside the cells of the file take none of them`, `Load all fills inserted first rows and columns
with what was cut into them`, `a
dragged number is saved in full where it lands, and a merge leaves one value`, `a load that fails is
offered again`, `a sort of a large CSV with a filter keeps every line whole`, `the
assistant sorts a large CSV once it is loaded, and is told how before`, `a large workbook without
formulas is sorted after Load all, saved and saved again`, `a large workbook with a formula is not
sorted, and says why` (and `a name that computes`, `a rule that computes`), `Load all is not offered
for a sort where formulas are known`.
  - **CSV and TSV Save** (owner decision, 2026-10-27). Opening either keeps its
    id, name and file handle. Save and Ctrl/Command+S write that format through the
    shell, in place wherever XLSX can save in place. Reuse Export CSV/TSV: the active
    sheet's display values, with Export's text-size limits. Save loads a workbook of which the
    grid has a part in full first, up to 250,000 cells (`FULL_LOAD_MAX_CELLS`). Above that it
    writes the opened text's own lines with the edited cells in them (`editedCsv` in
    `csv-source.ts`, 2026-12-31), with whole rows and columns inserted and deleted, with
    areas filled with one value (2027-01-01; each cell in the format its field opened with) and
    with the results of formulas (2027-01-01), which are waited for, also while the sheet shows its
    formulas; of `A:A 2:2` only the shared cells have to be in the grid. Cells cut and pasted within
    the sheet take their fields along (2027-01-01); a pasted blank makes no line longer. Sizes,
    hidden lines and merges (the cells they cover are written blank) do not keep the file from its save. After a cut to or from another
    sheet, and with a formula that fills several cells or reads cells the grid does not have
    (`SUM(A:A)`, `#N/A` on the screen), it writes nothing and says that the file is too large. The
    commands that sort, drag or shift cells never reach this save: they need the whole file in the
    grid (Moving cells in a large workbook). Acceptance (unit,
    `apps/sheets/tests/large-csv-moves.test.ts`): `cells cut and pasted in a file too large to load
in full keep their text`, `a filled area beside cells that were cut keeps its formats`, `a file too
large to load in full is saved after widths, hidden lines and merges`, `cells cut to another sheet
leave a file too large to load in full unsaved as CSV` (and `from`); (unit,
    `apps/sheets/tests/large-csv-save.test.ts`): `an edited file over 50,000 cells is saved with
every row`, `an edited file too large to load in full is saved from its own lines`, `an area filled
in a file too large to load in full is saved whole`, `a file too large to load in full is saved with
results, also in formula view`, `a file too
large to load in full says so, and loads nothing`.
    - **As the file is written** (2026-12-24; `csvForm` in `csv-source.ts`, `web/text-save.ts`).
      A save in the file's own format, Save As under another name and an outside agent's save
      too, keeps its separator, its `sep=` line, its line end (the first one in the file, for
      every row), whether a line end closes it, its encoding and its byte-order mark. An edited
      field is quoted where its own was without need, a new row's where the last row's is, and
      every field where the file quotes all. A short row stays short, and blank last rows and columns stay. An edited
      number takes the decimal the file was opened with; where that is not the Region's, a formatted
      number is written in full and a date as ISO 8601, as the format would draw the Region's marks.
      Text the encoding cannot hold is saved as UTF-8 with a byte-order mark, and a notice says
      so. A file of plain ASCII states no encoding: with its first other character it is saved
      with a byte-order mark, as Excel reads it wrong without one; a UTF-8 file that already
      held such characters without a mark stays without one. An export, a save in another format, and the copy of a file larger than a sheet are
      written as Export writes: the Region's separator or the tab, UTF-8 with a byte-order mark
      and CR LF.
    - **Never less than the file had.** A cell nobody changed is written as the file had it
      (`1.50`, `1e5`, `2024-01-05`, a CR LF inside quotes): the tab hands its opened text to the
      writer. A cell is untouched exactly when it equals the cell its field opens as (value, type,
      rich text, number format, no formula), made by the load's own `constantCell`
      (`csv-source.ts`), read with the file's decimal.
      A cell keeps its text where it goes: the edit journal's list of what moved (rows, columns,
      sorts, drags, cells cut, inserted and deleted) gives the field to compare with
      (`fileCellFinder` in `file-cells.ts`). The list only chooses that field, so a move it lacks,
      the assistant's sort, costs the spelling (`1.50` becomes `1.5`), never the value. Of merged
      cells only the first is written, by an export too: the text has no merges, so what the others
      had is gone.
    - Any other cell, and every cell of an export, is written by its number format, never cut to
      the column's width: a General number in full (15 significant digits, whole numbers whole),
      no `####` and no `*x` fill. A number entered over a field, still in the format that field
      opened with, keeps that format only where its text opens again as the same number (to 15
      digits; `2,345` over `1,234`); else it is written whole and plain: 2345.67 over `1,234`
      as `2345.67`, 0.125 over `12%` as `0.125`, 319 over `(1,234)` as `319` (the format adds a
      blank), 26 hours over `8:30` as `26:00:00`, and a date with a time over a date as ISO 8601,
      which opens as text. Text comes from `cellText` (JSON too): the value, line breaks
      included, or the rich text as it shows.
    - A file with more rows or columns than a sheet holds, or with bytes that are not valid in its
      encoding (said at opening; conversions.md, Text encodings), makes the first Save a Save As
      (shell.md, A file that must not be saved over); an outside agent's `document_save` of it is
      refused, as for JSON (conversions.md, 6). So does a tab restored from its recovery copy, a
      workbook that knows neither the file's own texts nor the rows left out.
    - Acceptance (`apps/sheets/tests/csv-save-live.test.ts`): `every cell of a file, untouched or
edited`, `a file keeps its own delimiter rules: TSV, and a new row and column`, `a cell that moved
keeps its text, its line breaks and its whole number`, `any mix of inserts, deletes, moves, sorts
and edits writes each cell as its own field`, `a number over a field keeps the format of
the field only where it opens again as that number`, `a date with a time over a date is saved with its time`, `a wrapped cell with line breaks saves its
text: moved, edited, or a formula result`, `random files come back byte for byte, and
one edit changes one field`, the group `a saved CSV is written as its file is`;
      (`web-bridge.test.ts`) `a saved CSV keeps its encoding and byte-order mark, and says when it
cannot`, `a CSV of plain ASCII gets a byte-order mark with its first other character`; (E2E, `sheets-csv-save.spec.ts`) `CSV Save keeps the text of cells
whose row was sorted or whose neighbour was deleted`; (`web-bridge.test.ts`) `a CSV with
more rows than a sheet holds is never saved over unasked`, `a CSV with bytes that are no text
says so and is never saved over unasked`.
    - A single sheet containing plain values saves without a warning. More than
      one sheet, formulas, cell/row/column styles or number formats, merges, notes,
      charts/pictures/shapes, conditional formatting, validation, tables, filters,
      pivots or sparklines trigger a small existing-style modal. Inspect the live
      model and current visuals; built-in default cell styles do not count, nor do the number
      formats a CSV's own fields opened with (a date, `£5.50`, `08:30`), which a save writes back.
    - The modal says that CSV/TSV keeps only the current sheet's values, formulas
      become results, and formatting and other sheets are lost. **Save as CSV/TSV**
      keeps the format; **Save as .xlsx** uses the shell's Save As picker and writes an
      XLSX copy, the tab keeping its own file (shell.md, Save as type). Cancel, backdrop or Escape write nothing.
      The save waits for the answer without a limit (`delimited-save-dialog.test.ts`, `the question of a CSV
save may stay open for as long as the person likes`).
    - **Don't ask again** is stored as `1` at
      `localStorage['gladoffice.sheets.delimitedSaveNoWarning']` only when the
      user chooses to keep CSV/TSV. It skips this warning for both formats, retaining
      the text format. The live workbook keeps its features until closed; background
      recovery captures are XLSX so recovery does not discard those features.
    - An AI's or a batch's Save As (`agent: true`; agent-rpc.md, No editor dialog on an AI
      save; conversions.md 10.3) shows no warning and keeps the text format. Acceptance:
      `Save As CSV with agent asks nothing` (`apps/sheets/tests/web-bridge.test.ts`).
    - A Save As CSV, TSV or JSON asked for while the workbook is still opening (the
      editor has mounted, but its controller or the sheet is not there yet) answers "not
      ready" (`EditorNotReadyError`), as a capture does, never "Unable to save the
      workbook."; the hidden host of Batch convert then asks again (conversions.md 10.3).
      Acceptance: `Save As CSV while the workbook is still opening answers not ready`
      (`apps/sheets/tests/web-bridge.test.ts`).
    - The warning title, explanation, save choices and checkbox follow the UI
      language in all 21 languages, keeping the chosen CSV/TSV format name.
      Acceptance: `delimited-save labels follow every loaded language and keep the chosen format`.
    - Acceptance: `single-sheet plain values need no delimited warning`,
      `formulas, another sheet and styles need a delimited warning`,
      `non-value workbook features need a delimited warning`, (on the live workbook,
      `apps/sheets/tests/delimited-save-live.test.ts`) `a note added to a plain sheet needs
a delimited warning` and the same for conditional formatting, a validation rule and a
      filter,
      `CSV and TSV saves keep their identity and use the text exporter`,
      `choosing xlsx captures a workbook and cancelling writes nothing`,
      `delimited recovery captures preserve workbook features as xlsx`,
      `an editor-selected format uses Save As and writes a copy`,
      `CSV and TSV Save writes edited values without a warning`,
      `CSV Save warns, cancels and saves formula results`,
      `CSV Save can switch to xlsx and remember keeping CSV`.
  - Through the office converter (done, 2026-10-14; architecture.md, The converter):
    - **Open.** `.xls` and `.ods` convert to `.xlsx` through LibreOffice's Calc module,
      so styles, merged cells, column widths and the rest come along. The workbook stays
      the file it was opened from, as Docs keeps a `.doc` (docs-format-entry.md) and as
      Excel and Calc do: it keeps the file's id, name and handle, the tab is `x.xls`,
      Save writes `x.xls` back in place (the workbook's xlsx converted), and Save As
      preselects `.xls`. Keeping the format needs the converter to write it back here
      (asked while the editor mounts, at most 5 s); where it can only read it, the
      result is a new xlsx copy (`<stem>.xlsx`, a new id, the first save asks where).
      `@gladoffice/office-convert` loads with a dynamic import when such a file opens,
      never with Sheets itself. While it works, a status box over the editor names the
      phase (downloading the converter with its percentage, starting it, converting)
      and has Cancel; the editor tells the shell (`onOpeningProgress`) so its loading
      screen does not cover the box. Cancel fails the opening with "The workbook
      conversion was cancelled." in the interface language. Where the converter cannot
      run (not deployed, the page not cross-origin isolated) the file opens through the
      engine's own converter (what it carries: above, First step) as a new
      xlsx copy, without an error, and `.xls` and `.ods` are not offered for saving. A
      converter that is only not downloaded yet, with no connection, fails the opening and
      says so (architecture.md, The converter): bare values would lose the formatting without
      a word. Acceptance: `an xls whose converter cannot download says so and never opens as
bare values` (`apps/sheets/tests/web-bridge.test.ts`).
      `.xlsb` always goes through calamine into a new copy (LibreOffice has no xlsb
      filter here). `.numbers` opens only through the converter, always as a new xlsx
      copy ([viewers.md](../viewers.md), More formats). A dock attachment converts the same
      way, without the status box. Opening a new copy tells the shell
      (`onOpenedAsCopy`), so the opened file is not the tab's own and its first Save As in
      a full-fidelity format takes the written file; CSV, TSV and JSON stay export copies
      ([shell.md](../shell.md), Save as type).
    - **Save as type** ([shell.md](../shell.md), Save as type): the workbook's own format
      (`.xlsx`, or `.xlsm` for a macro-enabled workbook, which also lists `.xlsx` with the
      macros notice and writes it without the VBA project: [gladsheet.md](../gladsheet.md),
      Macros), `.gladsheet` (a file, and a
      folder where folders can be written; [gladsheet.md](../gladsheet.md)) and, through the converter,
      Excel 97–2003 Workbook (`.xls`) and OpenDocument Spreadsheet (`.ods`) with the
      converter caution. The last two are listed only when the converter can write them
      here (asked once while the editor mounts, at most 5 s), so a build or page
      without it shows no chooser. Saving in one writes the xlsx as usual, then
      converts it; each converter step keeps the save alive (`onProgress`). `.xls` has no
      table references and LibreOffice writes `#N/A` for each, so in the copy that goes to the
      converter they name their cells (`$A$2:$A$9`; `$A4` for this row). Acceptance (unit,
      `packages/xlsx-gateway/tests/table-headers.test.ts`): `names the cells where the workbook
names a table, and no text that looks like one`. A workbook
      saved as `.xls` or `.ods` keeps saving in that format, and so does the tab the
      shell reopens on the saved file, since that file opens as itself.
    - **Recovery.** Recovery copies hold what Save writes (the `.xls` or `.ods`,
      converted without the status box), as Docs' recovery copies of a `.doc` do: a
      recovery copy is a file of its own name and format and reopens through the
      converter like the file itself, with every edit the format holds.
    - Acceptance (`apps/sheets/tests/web-bridge.test.ts`): `xls opens through
the converter as itself with its progress`, `an xls the converter cannot write back
opens as a new xlsx copy`, `a cancelled conversion fails the opening in the interface
language`, `without the converter xls opens through calamine as a new copy`, `xlsb never
goes through the converter`, `Save as type lists xls and ods only when the converter
can write them`, `the first format is the workbook's own`, `saving as xls converts the
workbook and later saves keep xls`, `an opened ods saved as xlsx keeps saving xlsx`, `a
recovery capture of an xls is an xls that reopens as itself`; (E2E, with the
      converter, `e2e/web/sheets-converter.spec.ts`) `xls opens through the converter
with its styles`, `ods opens through the converter with its styles`, `Save As xls
writes an Excel 97 file that reopens`, `an xls edited and saved stays an xls and
reopens with the edit`, `an ods edited and saved stays an ods and reopens with the
edit`. The styled fixtures
      (`fixtures/generated/styled-workbook.{xls,ods}`: A1 "Bold" in bold, B1 "Fill"
      on a yellow fill) were made from `styled-workbook.fods` with LibreOffice 26.2
      (`soffice --headless --convert-to xls` and `--convert-to ods`).
  - Files the corpus sweep found (architecture.md, Corpus round trips), unit tests in
    `apps/sheets/tests/corpus-findings.test.ts`:
    - Shared and inline strings contribute only their base text to cell values,
      including CSV export. A pronunciation guide can itself contain rich runs.
      Acceptance: `CSV excludes rich pronunciation guides from shared and inline cells`.
    - Sheets edits, Replace All and CLI cell writes keep pronunciation guides wholly
      within the common prefix or non-overlapping suffix of the old and new text.
      Suffix offsets shift by the length change in UTF-16 units. Other guides go,
      along with phonetic properties when none remain. Formulas and numbers lose all
      guides. Acceptance in `packages/xlsx-gateway/tests/shared-strings.test.ts`:
      `text edits keep only prefix and suffix guides without changing other cells`;
      in `packages/cli/tests/xlsx-phonetic.test.ts`: `a kana edit keeps readings of untouched letters`.
    - The text import writes text cells to a shared strings table, not as inline
      strings, so a CSV of a few hundred thousand rows (about 10 MB) stays under the
      engine's 64 MiB part limit. Acceptance: `a 9 MB CSV opens in Sheets`.
    - Large CSVs (2026-10-15). Converting a CSV into a one-sheet xlsx on the page made
      a worksheet part about four times the CSV, so from about 15 MB a CSV broke the
      64 MiB part limit (a 43 MB, 1,000,000-row CSV made 181 MB of sheet XML and took
      13 s to convert). The engine now builds a CSV's sheet itself (`openCsv`, Rust
      `csv_import.rs`): the engine worker decodes the bytes (byte-order mark, UTF-16,
      UTF-8, then the legacy charsets Excel writes, scored on the first MiB and the
      winner decoding the whole file). When legacy charset scores tie, opening a CSV
      or TSV uses the current UI language, as Data › From Text/CSV does: `ja` prefers
      Shift_JIS, `zh` GBK (decoded with GB18030), `zh-TW` Big5, and `ko` EUC-KR.
      This preference never overrides a BOM, valid UTF-8, or a better scoring charset.
      The worker hands the engine the decoded text as UTF-8 with the
      blank one-sheet package (`blankXlsxBuffer`). The engine resolves the delimiter by
      the same rules as the TypeScript import (Region formats, CSV delimiter; a `.tsv`
      pins the tab, and a delimiter chosen by hand wins), parses the text
      into the sheet's cell index (cells that look like plain numbers by
      `isNumericCell`'s rule are numbers, everything else text) and writes the
      workbook package that saving and recalculation use: the blank package with the
      sheet streamed into it, texts in the shared strings table. No worksheet XML is
      parsed, so the part limit does not apply to opening a CSV. A sheet holds
      1,048,576 rows and 16,384 columns, as in Excel: rows and columns past them are not
      opened, and the editor says so when it opens (Excel warns the same way). Memory
      is bounded by the text (at most 256 MiB as UTF-8) and the cells (at most
      10,000,000, about a hundred bytes each in the index; refused before any is read
      in). Measured in Node: the 45 MB, 1,000,000-row CSV opens in 3.5 s with 577 MiB of
      engine memory; the owner's 211 MB, 3.2-million-row city table opens its first
      1,048,576 rows in 5 s (900 MiB). In Chromium the 45 MB file shows its first cell
      6.1–8.2 s after it is chosen. CSV packages and streamed worksheet patches use
      DEFLATE level 1 to reduce edit/save/reopen latency; untouched ZIP members keep
      their original compressed bytes. A
      package whose sheet XML is larger than 64 MiB must also save cell edits and
      reopen. The save planner reads selected rows and worksheet metadata within the
      allocation limit; the archive writer copies untouched ranges in fixed buffers
      and streams the replacements into DEFLATE. Whole-part reads still refuse an
      allocation over 64 MiB, before allocating. The projection includes shared-formula
      rows so overwriting a master preserves its followers, and its combined metadata
      and rows must also fit within 64 MiB. The 128 MiB input, 256 MiB expanded
      archive, 10,000-entry, safe-name and actual-inflation checks remain in force;
      output sizes are checked before writing and inflated byte counts are metered
      while copying. Opening a large worksheet retains its bounded metadata and measured
      extent from the archive validation pass, reusing them for dimensions, sparklines
      and OLE objects instead of decompressing the same cell data for each reader.
      This temporary metadata is released when opening finishes. Cell and row
      attributes are decoded once, borrowing UTF-8 text until it enters the index.
      XML tag names are resolved once per event. Numeric and shared-string cell
      parsing reuses a scratch value buffer; metadata
      scans do not allocate row fragments when no rows were requested.
      The browser WASM build enables SIMD so the archive codec uses its vector paths.
      Acceptance (Rust):
      `browser_metadata_projection_preserves_the_used_extent`. Structural operations (row/column insertion, deletion and
      whole-sheet bulk fills) still require the full-part planner and retain its
      allocation limit; the existing AI size gate also remains.

      **Rows and columns in a worksheet over 64 MiB (2026-12-31).** _Built: the refusal at the command._
      Inserting, deleting or moving rows, columns, cells or blocks, sorting, merging and subtotals
      say at once that such a sheet cannot be saved with them, and change nothing. So does a paste
      that passes the last row or column, brings or covers merged cells, or moves cut cells
      (`largeSheetFailure`; the ribbon, menus, drag and shortcuts through the command gates, the
      assistant through its op gates, a paste through the clipboard's `refusePaste`). Before, the save refused after the work was done. The size is
      the part's as opened (`sourceXmlBytes`), the limit the save's own (`MAX_ENTRY_BYTES`). Cell
      edits go on. A CSV, TSV or JSON file is not held: it is saved from the grid as text, moved
      lines included. The CLI and MCP rewrite the part whole, up to their own limit of 256 MiB.
      Budget: 90 source lines. Acceptance in `apps/sheets/tests/large-sheet-lines.test.ts`:
      `rows, columns and blocks of a worksheet over the part limit are refused at the command`;
      `the assistant is told why, and still writes cells of such a worksheet`;
      `a worksheet at the limit takes a row, and so does a larger CSV, which is saved as text`;
      and in `large-sheet-paste.test.ts`:
      `a paste that adds rows, merges cells or moves cut ones is refused on a large worksheet`.
      Still refused only by the save: row heights, column widths, hidden and grouped lines, filters
      and new tables on such a sheet, and lines moved on another sheet that
      a formula of the large one names.

      _Designed, not built: the save of such changes._ Inserted,
      deleted or moved lines renumber every row below them, or every cell, and can change any
      formula, so the save has to write the whole part again. The way of cell edits does not serve:
      it holds the chosen rows as text on both sides, and here they are all rows. What it needs:
      1. _A pump in place of a plan._ The archive writer hands out the part in bands of whole rows
         (8 MiB), takes each band back changed and compresses it before it gives the next, with one
         band in memory. The reader keeps its place between bands: `readSheetRows` inflates the
         part from its start on each call, which would be quadratic. The rest of the plan (other
         parts, sheet list) is made before, as today.
      2. _The one function for references._ A band is rewritten as a small worksheet by the code the
         save has (`structure.ts`, `move-references.ts`), in JavaScript. A second one in Rust would
         be faster and would drift from it.
      3. _A first pass for what bands share:_ the master and range of each shared formula, whose
         followers can lie in a later band and which is written out when its cells come to read
         differently; the ranges of array formulas; the used extent. It also finds what the save
         refuses (an array formula cut in two) before a byte is written.
      4. _Head and tail as today:_ columns, merged cells, rules, links and filters stand before or
         after the rows and go through `moveSheetParts` as a worksheet without rows.
      5. _Formulas of other worksheets_ that name this one follow by the same pass, without new
         numbers, when they too are over the limit; now such a save is refused.
      6. _Stored results_ leave the formula cells as in any save that changes values.

      Sorting, moved blocks and inserted cells take cells from one band to another, and moved rows
      change the order of bands: they stay refused.

      Why not now (read through on 2026-12-31): it needs more than 500 lines and changes to the
      planner that upstream's updates would fight with. `planCellEditsToXlsx` (upstream's
      `xlsx-gateway.ts`) holds each touched worksheet as one text through every step after the
      rows have moved: cell edits, which are in the coordinates after the move and are nearly always in the
      same save as a new row, shared formulas and arrays they break up, the used extent, styles,
      links, rules, filters, notes and table headers. Each of those steps would need a form that
      works in bands, beside the pump, its protocol in Rust and TypeScript and the first pass (350
      lines by the earlier estimate, which left the edits out). The save still refuses what reaches
      it, names the part and leaves the file as it was (`archive-source.ts`).

      Measured with Node 24 on the shared Linux machine, using the same generated
      47,234,793-byte CSV with 1,048,576 rows and five columns. The worksheet XML is
      199,252,868 bytes (190 MiB); the edited package is 23,965,421 bytes. The test
      samples process RSS every 10 ms and records the WASM memory high-water mark.
      Fixture generation is excluded; reopening includes reading the first and last
      rows, which builds the worksheet index.

      | Engine    | CSV open | Edited save       | Reopen and read   | Peak WASM | Peak process RSS |
      | --------- | -------- | ----------------- | ----------------- | --------- | ---------------- |
      | Before    | 11.36 s  | Refused at 64 MiB | Refused at 64 MiB | 516 MiB   | 1,115 MiB        |
      | Streaming | 28.80 s  | 13.04 s           | 83.16 s           | 650 MiB   | 954 MiB          |

      These wall times were collected under varying shared load and are not a speed
      comparison: an earlier baseline open took 27.69 s at 1,074 MiB RSS. The new
      path completes the round trip while retaining allocation limits. Memory includes
      the cell index and compressed package; it is not just the streaming buffer.
      The regression can run against a preserved pre-change WASM build via
      `GLADOFFICE_TEST_XLSX_MODULE=file:///.../gladoffice_xlsx_wasm.js`.

      Chromium on the production preview at port 4221 opened the same CSV in 9.78 s
      and completed the UI edit, download, reopen and cell checks in 89.88 s. The
      performance test disables Playwright trace recording to avoid measuring its
      asset-capture and DOM-snapshot overhead. Traced runs took 30.61–39.90 s to open
      under shared load. Its 25 s opening and 90 s round-trip assertions
      remain in place. One unrelated Insert Icons unit test timed out under load
      and passed in isolation (flaky).

      Where the time goes (2026-11-10, Chromium CPU profile of the spec's steps on a
      production build, phase by phase, against the engine's own times in Node): the
      engine opens the CSV in 2.9 s, saves the edit in 4.6 s and reopens and reads in
      7.0 s (`a 40 MB CSV saves edits and reopens at Excel's row limit`); the grid
      adds about 1 s to each open (Univer's row layout over 1,048,576 rows). The rest
      was the Office compatibility repair on the page thread
      (architecture.md, Office compatibility on save): it parsed the 190 MiB worksheet
      to conclude it needed no fix, 10.2 s of the 19.9 s save window, plus collection
      pressure under load. It now sets plain rows aside (1.7 s, mostly unzipping; the
      saved package is unchanged), and the save window takes 7.1 s, 4.4 s of it the
      engine. Neither recalculation, the undo snapshot nor the recovery copy shows (the
      recovery copy's IndexedDB write is under 1 s). The page thread's busy time in the
      save window fell from 13.7 s to 2.7 s. Wall times on the shared machine (load
      average 9-39) are dominated by the load: in alternating runs of the spec the
      whole round trip took 29.5-68.5 s before the change (median 57 s, four runs) and
      36.7-88.0 s after it (median 39 s, five runs; the 88 s run missed the 25 s open
      budget at load 19-39, the open path being unchanged); the save step alone
      (edit to saved) took 17.2-26.7 s before and 7.9-19.5 s after. The 121 s miss was
      the repair's parse and its collection pressure under heavy load. The remaining
      time is the engine's (open, save, reopen in the worker). Guard (unit, `packages/ooxml-repair/tests/large-sheet.test.ts`):
      `rows of plain values never reach the XML parser`.

      One pass per journal (2026-11-17). Chromium profile of the spec on a production
      build (quiet machine, 35.7 s in all): opening 7.2 s (the engine's openCsv 3 s, the
      page 3.7 s, about 0.4 s of it Univer's table filter asked once per row), the save
      12 s (the engine's streamed row read 5 s and archive write 2 s, then on the page
      the repair 3.5 s, 2.5 s of it fflate unzipping the 190 MiB worksheet, and 2 s of
      browser storage), reopening 15 s (the engine's open 4 s and worksheet index 8 s,
      the page 4 s). Under load a second cost appears: the spec's Save As comes more
      than 1.2 s after the edit, so the recovery copy's background capture of the same
      edit is already running, and the Save waited for it and then ran the whole pass
      again (two row reads of 6-27 s each at load 20-37 on the dev server). Now:
      - The bridge keeps the last archive a save request wrote, by its request (as
        JSON) and the session bytes it started from, and the last capture's repair, by
        the bytes the capture handed out: the same journal against the same bytes is
        the same archive, so a Save right after the recovery capture of the same edits
        takes its bytes and its repair, and any edit (a new request) plans and writes
        again. A split save's first phase is never reused. The formula-result pass
        still runs on the reused bytes for a user save. Acceptance
        (`web-bridge.test.ts`): `a Save right after the recovery capture of the same
edits writes and repairs once`, `an edit after the recovery capture is written
again`.
      - The repair inflates the large worksheet with the browser's own zlib
        (architecture.md, Office compatibility on save).
      - Removing the saved tab's recovery copy compares its bytes in a plain loop
        (`equalFileContent`, platform): a callback per byte took 0.5 s for the 24 MB
        workbook. Acceptance (`packages/platform/tests/platform.test.ts`): `a recovery
copy equals a file of the same bytes, whatever its time`.
        What remains is the engine's (row read, archive write, open and index) and the
        grid's layout; the budget is unchanged.

      Off the page (2026-11-24, worker audit rows X1, X2 and W6). Same-origin editor
      frames share one thread with the shell, so whatever a CSV open or a workbook save
      does on the page freezes the whole window. Now:
      - A CSV, TSV or JSON file goes to the engine worker as its raw bytes (a copy, its
        buffer transferred: the shell keeps its own). The worker decodes them (the
        charset rules above, the UI language's legacy charset passed along), turns a JSON
        list into its CSV, encodes the text as UTF-8, builds the blank package and opens
        it, and hashes the package; the page gets the metadata, the package and its
        SHA-256. Crash recovery reopens from the same raw bytes. Acceptance
        (`web-bridge.test.ts`): `a CSV reaches the engine worker as its raw bytes and
the page decodes nothing`.
      - The workbook's archive stays in the worker (`XlsxWorkerClient.hold`): the
        first request that names a byte array sends it once (a copy, transferred), and
        later requests name it by a handle, so a save no longer copies up to 128 MiB
        into the worker for each archive read. An archive the engine wrote (a save's
        result, a CSV's package) stays there under its handle as well. A handle is
        released when the page lets go of its bytes; a restarted worker is sent each
        archive again. A workbook's SHA-256 is computed in the worker from the held
        archive. Acceptance (`packages/xlsx-wasm/tests/client.test.ts`): `an archive
crosses to the worker once and is named by its handle after that`, `a restarted
worker is sent its archives again`, `an archive the worker wrote is held without
crossing back`; (`host.test.ts`) `the engine host resolves held archives and
keeps written ones`, `a released archive is dropped`, `a held archive's buffer is
never transferred away`; (`bridge-engine.test.ts`) `a workbook's archive crosses
to the engine worker once per session, not per save`.
      - The save plan (`planWorkbookChanges`) and the Office compatibility repair
        (`repairPackage`) run in the engine worker (neither needs the DOM; the repair's
        picture conversion uses `OffscreenCanvas`, which workers have), or in one of their
        own when their code could not load there (shell.md, Idle preload). The plan reads
        the parts straight from the engine, with no copy at all; each finished step,
        and each engine call within one, still restarts the shell's capture timeout (at
        Excel's row limit the array-formula scan took 39 s and the row read 25 s in
        Firefox under Playwright, over the one-minute limit together; 2026-12-21). The
        formula-result pass (Formula results in the saved file) runs there too, on the
        archives the worker holds, so only the saved package crosses back (decision
        2027-01-02; on the page it held a 2.7 MB workbook's recovery copy for two tasks
        of 0.7 and 1.2 s). It writes the same bytes as before.
        Acceptance (`formula-results-save.test.ts`): `the pass in the engine worker
writes what it writes from the page, with each archive's own input checks`;
        (`web-bridge.test.ts`): `the save plan and the repair run in the
engine worker`, `a converted workbook loses its values in the engine worker`, `each finished save step and each engine call of the plan restart
the shell capture timeout`.

      Acceptance (Rust):
      `browser_streams_large_parts_but_refuses_large_allocations`,
      `browser_streaming_patches_preserve_untouched_bytes_and_reject_overruns`,
      `browser_streaming_rejects_large_tokens_and_expanded_outputs`,
      `browser_large_xml_allocation_guard_is_case_insensitive`;
      (unit) `a 40 MB CSV saves edits and reopens at Excel's row limit`;
      (E2E) `a 40 MB CSV edits saves and reopens within its time budget` (90 s for
      open, edit, save and reopen; the initial open retains its 25 s budget).
      Acceptance
      (Rust): `csv_rows_parse_like_the_text_import`,
      `the_delimiter_resolves_like_the_text_import`,
      `numeric_cells_follow_the_text_import_rule`,
      `a_csv_session_reads_like_its_own_package`,
      `rows_and_columns_past_excels_limits_are_cut_and_counted`,
      `csv_input_is_utf8_within_the_limits`; (unit) `a 40 MB CSV saves edits and reopens at Excel's row limit`
      and `a CSV the engine built saves an edit and reopens` (`corpus-findings.test.ts`), `csv and tsv open through the engine text import and
reopen from their text` (`web-bridge.test.ts`), `picks the charset from the first
MiB and decodes the whole file with it` (`csv-import.test.ts`); unit
      `web-bridge.test.ts` › `CSV opening uses the current UI language to break charset ties`,
      `CSV opening keeps Unicode and stronger charset matches across UI languages`;
      E2E `CSV charset ties follow the UI language when opening a file`
      (`sheets-formats.spec.ts`); (E2E,
      `sheets-large-csv.spec.ts`, untraced) `a 40 MB CSV edits saves and reopens within its time budget`
      (25 s open, 90 s round trip, scaled by three under Playwright Firefox). The release
      suite runs this spec by itself with one worker after the parallel shards. Use the
      same order locally on a quiet machine ([CI runners](../../testing/ci.md#load-sensitive-specs)).
      (E2E, `sheets-formats.spec.ts`) `a CSV longer than a sheet opens its first 1,048,576 rows and says so`.

    - The converter opens a file with calamine's reader for the format its content
      shows (an OLE2 compound file is xls; a zip with `xl/workbook.bin` is xlsb, with
      `xl/workbook.xml` xlsx, with `content.xml` or an ODF spreadsheet `mimetype` ods),
      so a damaged file reports its own error, not "Cannot detect file format".
      Before an ods is read, whitespace-only text outside paragraphs in `content.xml`
      (indentation) is dropped: calamine fails on it (0.39 before a sheet's named
      ranges; 0.36 also between a row's cells). Acceptance:
      `an ods whose content.xml is indented opens in Sheets`; Rust (`convert.rs`):
      `indented_ods_reads_like_unindented_ods`,
      `an_ods_without_content_xml_names_the_missing_part`.
    - An xls array formula (`{=A1:A3*10}` over B5:B7) converts as one `t="array"` formula
      over its range on the anchor cell, the other cells keeping their stored values; a
      formula typed into several cells (`=$B$1`) stays in each. calamine 0.39 returns an
      array formula's text for every cell of its range without the range, so the range
      comes from the file's Array records (`xls_arrays.rs`). xlsb array cells come from
      calamine without a formula and keep their stored values. Acceptance:
      `an imported xls keeps its array formula over its range and its repeated formulas`;
      Rust (`convert.rs`): `an_xls_array_formula_stays_one_array_formula_over_its_range`.
    - A name of an xls comes along with its whole formula, and so do the formulas that use it
      (2026-12-31, `xls_names.rs`): a constant, a formula, several ranges. calamine 0.39 reads
      only the first token of a name's formula, but the whole formula of a cell, in the same
      tokens; so it is given a workbook in memory with each name's formula in a cell. A name
      without a certain text stays out, and the cells that use it, or a name built on it, keep
      their values: one with an array constant, a relative reference (it counts from the cell
      that uses the name), a span of sheets, another workbook, a macro function or a quote inside
      a text, one that is a cell in an .xlsx (`TAX2020`), and any name of an .xls older than Excel 97. Size: at most 250 lines of source.
      Acceptance, Rust:
      `an_xls_keeps_the_formulas_that_use_names_for_more_than_one_range` (`convert.rs`),
      `a_name_is_read_whole_or_not_at_all` (`xls_names.rs`),
      `the_names_of_an_old_workbook_come_along` (`converted_names.rs`).
    - An xlsx or xlsb sheet the workbook names a chart sheet (its relationship type) converts as
      an empty sheet beside the others; any other sheet calamine cannot read, such as a
      worksheet without `sheetData`, fails the conversion rather than becoming a blank
      tab. Acceptance: Rust (`convert.rs`):
      `a_chart_sheet_converts_as_an_empty_sheet_beside_its_data`, `an_xlsb_with_a_chart_sheet_opens`,
      `a_worksheet_without_sheet_data_is_an_error_not_an_empty_sheet`.
    - XLS and XLSB keep the workbook date system, including for times and formula results.
      XLSB future functions keep their Excel names, including nested calls. An unreadable
      call leaves the stored result. The cells of an XLSB keep their number formats (2026-12-31,
      `xlsb_formats.rs`): the style index of the cell records and the format tables of
      `xl/styles.bin`, which calamine does not give, are read beside it; fonts, fills, borders
      and the formats of empty cells are not. Where a format cannot be read, a date shows as a
      short date, a time of day and a duration as such, and any other number plain. Acceptance:
      `binary_workbooks_keep_the_1904_epoch`, `xlsb_future_functions_and_stored_values`,
      `an_xlsb_keeps_the_number_formats_of_its_cells`,
      `an_xlsb_format_that_cannot_be_read_leaves_the_cell_plain`,
      `a_time_and_a_duration_of_an_xlsb_are_no_dates`.
    - Formulas and dates the converter carries over (2026-11-19, found by the Sheets
      corpus; `convert_formula.rs`). An ods formula is OpenFormula (`of:=[.A1]*3`,
      `;` between arguments, `[$'Sheet'.A1:.B2]`, `{1;2|3;4}`); it is written in Excel
      A1 syntax (`A1*3`, `'Sheet'!A1:B2`, `{1,2;3,4}`, `COM.MICROSOFT.X` as `_xlfn.X`).
      A formula with no faithful Excel form (an ODF-only function such as
      `ORG.OPENOFFICE.WEEKS`, a range across sheets, the `~` and `!` reference
      operators, a deleted reference, another dialect such as `oooc:`) is left out and
      the cell keeps its value. An xls formula calamine decodes only partly (an unknown
      function as `User(...)`, a reference past IV65536) is left out the same way. An
      ods date, date-time, time or duration is a serial number counted from 1899-12-30,
      as LibreOffice's own xlsx export writes it, with a date (numFmt 14), date-time
      (22) or `[h]:mm:ss` (46) style, not ISO text. Acceptance: Rust (`convert.rs`):
      `ods_formulas_are_written_in_excel_syntax`,
      `ods_dates_and_times_become_serial_numbers_with_a_date_style`,
      `xls_formulas_with_unknown_functions_or_references_past_iv65536_are_dropped`;
      `apps/sheets/tests/bridge-engine.test.ts`: `an imported ods keeps its formulas in
Excel syntax, and they recalculate`. Left for Beta: xls formulas calamine does not
      expose at all (most of them; values only).
    - A chart sheet (`xl/chartsheets/`) opens as a tab showing its chart, marked
      `chartSheet` in the sheet metadata. It has no cells: the grid refuses to edit
      one ("This is a chart sheet — its cells cannot be edited."), the save plan refuses
      cell, format and structure edits addressed to one with the same reason, and
      every save keeps the chart sheet's parts byte for byte, like any other part the
      editor does not change. Print and Export PDF of a chart sheet give one page
      holding its chart, scaled to the printable area with its shape kept, in
      landscape unless the page setup says otherwise (as Excel prints it; checked
      against Excel 2024's PDF of `fixtures/sheets/21`, 2026-11-06).
      `Page Layout and the assistant use the chart sheet landscape default`. Acceptance: `an
xlsx with a chart sheet opens and keeps the chart sheet on save`, `a chart
sheet prints its chart on one page, scaled to the printable area`
      (`print-pages.test.ts`), `a chart sheet's cells cannot be edited`
      (`sheet-edit-guard.test.ts`); Rust:
      `chartsheet_keeps_its_tab_and_renders_its_chart`.
    - An Excel 5 dialog sheet (`xl/dialogsheets/`) has no cells either: it opens as a
      tab marked like a chart sheet, cell edits there are refused (the save plan names it
      a dialog sheet), and every save keeps its parts as they were. Acceptance: `saves a
cell edit next to a dialog sheet and keeps the dialog sheet as it was`, `refuses a
cell edit on a dialog sheet by name` (`xlsx-producer-compat.test.ts`); Rust:
      `dialog_sheet_keeps_its_tab_without_cells`.
    - A workbook in the main namespace of the Excel 2007 beta
      (`http://schemas.microsoft.com/office/excel/2006/2`) is read and saved like one in
      the SpreadsheetML namespace. Acceptance: `saves a workbook in the main namespace of
the Excel 2007 beta`.
    - Moving a legend replaces its manual placement and preserves its formatting, overlay
      and hidden entries. Acceptance (`packages/xlsx-gateway/tests/chart-labels.test.ts`):
      `moving a legend keeps its styling and hidden entries`.
    - Labels of a changed chart: a combo that becomes one type keeps each series' labels as its
      own plot had them. A label place the new type or stacking does not have (outside the end
      of stacked bars, any place in an area or doughnut chart) is left out, and the labels go
      where Excel puts them. Acceptance (`packages/xlsx-gateway/tests/chart-labels.test.ts`):
      `a combo that becomes one plot keeps the labels of the plot that showed them`,
      `stacked bars have no place outside their end, and other edits leave the places alone`.
    - A chart's data table (`c:plotArea/c:dTable`) is drawn under the plot of a column
      chart, on a sheet or a chart sheet, as Excel draws it (2026-11-07, checked against
      Excel 2024's PDF of `fixtures/sheets/21`): a header row of the categories, which
      replace the category axis labels, then a row per series with its values in the
      series' number format, headed by the series name and, with `showKeys`, its legend
      key; stacked columns list the series in stack order, top series first. Lines
      between rows (`showHorzBorder`), between columns (`showVertBorder`) and round the
      table (`showOutline`) follow the file. Horizontal bar and line charts do not draw
      a data table yet. Acceptance: Rust `chart_data_table_flags_are_read`; Sheets
      `a column chart draws its data table under the plot`
      (`chart-data-table.test.ts`).
    - **Stock charts (2027-01-01):** `c:stockChart` is its own kind (`stockChart` in the chart's
      types), drawn as the line chart it is, its lines and markers as the file has them, with
      what joins its series: a line from the highest to the lowest value of each category
      (`c:hiLowLines`) and a bar from the first series to the last (`c:upDownBars`), white where
      the value rose and dark where it fell. Line charts that have them draw them too, each plot
      across its own series only. A category whose first or last series is blank has no bar, one
      with no value no line (a chart that plots blanks as zero has both); a change of type leaves the marks out, as the save does.
      In a line chart with a second value axis, the lines and marks of the plot on it
      (`onSecondaryAxis`) are measured by that axis, whose values stand at the right; the longest
      series says how many categories there are. Its
      series take no edit of their own ranges, as before. A stock chart with columns of volume still
      shows all series as columns; surface and bar-of-pie charts show as columns.
      Acceptance: Rust `a_stock_chart_tells_its_kind_and_what_joins_its_series`; Sheets
      `a stock chart draws each day from its highest to its lowest value, and its body from open to close`
      (`chart-range-marks.test.ts`), `a day without its opening price has no body`, `the marks of one plot pass over the series of another`,
      `the lines and the marks of a plot on the second axis are measured by that axis`,
      `a day the first series has no value for keeps its line`.
    - **Error bars (2027-01-01):** `c:errBars` of a column, bar, line, stock or scatter series are
      drawn as Excel 2024 draws them (compared with its PDFs of 12 workbooks): a fixed amount, a
      percentage of the value, the standard error, or the amounts the file gives (one amount
      stands for every point; a point past the last has no bar), each from its point; standard
      deviations from the mean of the series. They reach over the largest value when the axis
      finds its end, and stop at the axis. Amounts that name cells follow the cells, also when
      the file stored none. Not drawn: on stacked series, where no workbook of the corpus has them,
      and amounts in two or more ranges stay those of the file.
      `editChart` has `errorBars` (sheets-agent.md, Chart axes). A change to a kind of chart that
      holds neither these nor trendlines (pie, doughnut, area) drops those asked for before; Undo
      brings them back. Acceptance: `a kind of chart without error bars and trendlines drops those
asked for before` (`edit-journal.test.ts`), `a chart is redrawn once when its %s alone change`
      (`chart-formula-results.test.ts`), Rust
      `error_bars_and_trendlines_are_read`; Sheets (`chart-error-bars.test.ts`)
      `error bars are as long as Excel draws them`,
      `standard deviations stand on the mean, and one amount is every point’s`,
      `scatter and bar charts draw error bars along their value axis`,
      `the axis reaches over the error bars`, `amounts from cells move with their cells`,
      `a long series is drawn with its error bars, trendline and bubbles`.
    - **Trendlines (2027-01-01):** every `c:trendline` of a column, bar, line or scatter series is
      drawn: linear, exponential, logarithmic, power, polynomial (order 2 to 6) and the moving
      average, with the file's color, width and dash, its forecast (`forward`, `backward`) as far as
      the plot reaches, a fixed intercept, and the equation and R² Excel writes (compared with its
      PDFs of 8 workbooks; only the linear one was drawn before). A factor under 0.0001 has one
      digit and an exponent of two, `2E-05`, as in Excel's General format. The equation leaves out a term
      only when it adds nothing at the x of the data, and a level line has an R² of 0 unless it
      goes through every point. Categories count from 1. Not
      drawn: on stacked series and on the line series of a combo chart; a trendline's entry in the
      legend, its arrowheads, and a label moved or formatted by hand. The axis does not grow for a
      forecast. `editChart` has `trendlines` (sheets-agent.md, Chart axes). Acceptance: Rust
      `error_bars_and_trendlines_are_read`; Sheets (`chart-trendlines.test.ts`)
      `a polynomial trendline has the equation Excel writes`,
      `a polynomial over dates goes through its points`,
      `the equation over close dates has the terms that count there, and only those`,
      `a level line explains nothing of values that differ`,
      `a moving average begins at the point that fills its period`,
      `exponential, logarithmic and power trendlines are fitted as Excel fits them`,
      `a trendline wears the color and the dash of the file and stays in the plot`.
    - **Bubble charts (2027-01-01):** `c:bubbleChart` is its own kind (`bubbleChart` in the chart's
      types, `bubbles` of a series) and drawn on two value axes; it was columns. The largest bubble
      of all series is a quarter as wide as the plot is high, times the chart's scale, the others
      by their area (or width, `sizeRepresents`); a size of 0 or less has none, and the axes reach
      around the bubbles. Sizes that name cells follow the cells. Series take no edit of their own
      ranges, and a copy of the chart within the editor is a column chart, as before; the
      file's own chart is kept as it is. Bubbles with a 3-D look are flat; `showNegBubbles` and size labels are
      not shown. Acceptance: Rust `a_bubble_chart_tells_the_sizes_of_its_points`; Sheets
      (`chart-bubbles.test.ts`)
      `the largest bubble of all series is a quarter of the plot, the others by their area`,
      `the scale of the chart, sizes as widths and sizes of no bubble are kept`,
      `points without x values are counted, and the sizes follow their cells`.
    - The browser bridge builds a workbook's metadata from the engine's open result and
      checks it against the strict schema, with a real engine in its test (the bridge
      test mocks the schema). Acceptance: `a workbook opened through the browser bridge
passes the strict metadata check`.
  - Second step (done): output in the browser. The web build and the desktop app run the
    same code; every file goes out through the shell's `exportFile`, so the desktop app
    shows its save dialog and a cancel writes nothing.
    - File › Export CSV writes the active sheet's displayed values as
      `<workbook stem>.csv` (UTF-8 with a byte-order mark, as before). It does not ask
      about formulas first: the menu item says CSV, and the status message names the
      exported sheet when the workbook has more than one.
    - File › Export TSV does the same with tabs between the fields, as
      `<workbook stem>.tsv`, so a `.tsv` saves back to its own format as a `.csv` does
      (owner decision, 2026-10-26). Fields with a tab, a line break or a quote are quoted
      as in CSV. The workspace control exports `tsv` beside `csv`. Acceptance (unit):
      `File › Export TSV writes the active sheet tab-separated as <stem>.tsv`
      (`csv-export.test.ts`), `the workspace control exports the active sheet as TSV`
      (`control-hooks.test.ts`).
    - Export CSV, Export TSV and Export HTML put "Exporting CSV…" ("TSV…", "HTML…") in
      the status bar at once and let it paint before the sheet is read, as Export PDF and
      Print do with "Rendering the PDF…" and "Preparing to print…" (shell.md, Long
      actions give immediate, visible progress); the outcome message replaces it, and an
      export with no active sheet clears it. Save As CSV, TSV or JSON does the same with
      "Saving as CSV…" (after the loss warning, so no dialog hides it) and clears it once
      the text is made; Save As xlsx already shows "Saving N edit(s)…" before it writes.
      Acceptance (unit, `apps/sheets/tests/export-busy-status.test.ts`):
      `File › Export CSV shows its status and paints it before the sheet is read`,
      `File › Export TSV shows its status and paints it before the sheet is read`,
      `File › Export HTML shows its status and paints it before the sheet is read`,
      `Save As CSV, TSV or JSON shows its status and paints it before the sheet is read`.
    - The sheet is read for CSV, TSV and JSON in slices (quality.md, Long tasks yield), so the
      window answers meanwhile: nearly all the time is the grid's own reading of each shown
      cell, which only the page can do. A change to the workbook between two slices (an edit,
      a formula's result) starts the read again, then in one go; the tab stays unsaved, as the
      edit came after the save began. Before each read an edit's results are waited for (An
      edit's results, below). Acceptance (unit, `apps/sheets/tests/csv-save-live.test.ts`): `a
long sheet is read in slices, and an edit made meanwhile is in the text whole`, `a row
inserted while a save reads leaves every other field as the file has it`, `a value set
meanwhile is in the CSV and the JSON with the results it gives`, `a row inserted meanwhile
leaves no formula without its result`, `an edit while the first one calculates is waited for
too`, `Manual calculation writes the results the sheet shows`, `results that do not come in
30 seconds refuse the file`.
    - **A formula entered in a large workbook.** Of a workbook over 50,000 cells the grid has the
      rows near the screen. A formula entered there in any way that reads cells the grid does not
      have, or may (`INDIRECT`, `OFFSET`, a name), has the workbook loaded in full at once, with
      the status of any full load (`past-grid.ts`). Until then the cell shows `#GETTING_DATA`,
      never the sum of the loaded rows; then the grid calculates it as every other. Above 250,000
      cells (`FULL_LOAD_MAX_CELLS`), or when the load fails, it shows `#N/A`; the status says that
      the formula was recorded, and a full load asked for by hand gives the result. The file's own
      formulas start no load. Acceptance (unit, `apps/sheets/tests/large-typed-formulas.test.ts`):
      the cases of `has the sum of every row in`, `gives every kind of result, also over a formula
of the file and after a sheet is renamed`, `is calculated in Manual calculation after one Calculate
Now`, `is undone while the workbook loads, and saved while it loads`, `is #N/A with the message
where the workbook is too large to load`.
    - **An edit's results.** The formulas calculate only some 100 ms after an edit, and an
      inserted row empties those it moves until then. The sheet counts, from its start, the
      edits Univer calculates after and those a calculation has ended with (`watchEdits`), and
      while one is uncalculated, in Automatic calculation, a save or export as CSV, TSV or
      JSON, Print, Export PDF and Export HTML wait for the results (`settleEdits`): the edit's
      own calculation, and a full one, which takes seconds with many formulas, only when none
      begins within a second. A workbook over 50,000 cells is calculated by the engine
      (`univer-sync/recalc.ts`): with an edit made, its run is waited for too (until
      2026-12-24 a value entered just before was there with the old results), and again after
      an edit made during the wait, under the status each shows as it starts. Print pressed again opens no second dialog. Without the
      results within 30 seconds each stops with its usual failure message and writes or prints
      nothing. With no such edit nothing recalculates; Manual calculation gives the results the
      sheet shows. An agent's PDF has its own rule (conversions.md, Formula results are
      settled). Acceptance (unit, `apps/sheets/tests/csv-save-live.test.ts`): `a value entered
just before a save, an export or Print is there with its results`, `an edit waits for its own
calculation, and a full one runs only when none begins`, `a large workbook's edit waits for the
engine that calculates it`, `a change of format has
no results to wait for`, `Print and Export HTML stop when the results do not come in 30
seconds`.
    - Export PDF, Print, Export CSV, Export TSV and Export HTML asked for while the
      workbook is still loading in full (the full load a small workbook starts at open,
      or Load entire workbook) wait for that load and then run; meanwhile the status says
      the export needs the fully loaded workbook. Before, they refused with that message
      and the load's own "Workbook fully loaded" replaced it at once, so the export
      seemed to do nothing (WebKit, whose load is slower, 2026-11-16). With no full load
      running they refuse as before. Acceptance (unit,
      `apps/sheets/tests/after-full-load.test.ts`): `an export during the full load says
it waits, then runs once the load ends`, `an export with no full load running runs
at once (and refuses with its own message)`, `a workbook replaced during the wait
drops the export`.
    - A read of the visible cells that ends after the full load leaves the status line at
      "Workbook fully loaded" (`apps/sheets/tests/range-on-its-way.test.ts`: `a read that
ends after the full load leaves the status line to it`).
    - A full load whose read fails says why (or "Unable to read the range.") in place of
      "Loading the entire workbook…", unless another workbook was opened meanwhile.
      Acceptance (unit, `apps/sheets/tests/after-full-load.test.ts`): `a whole-workbook load that
fails says so`.
    - **An open cell edit.** Print, Export PDF, Export CSV, Export TSV and Export HTML first
      enter the cell still being edited, as Save does; until 2026-12-24 the typed value was
      missing from the page or the file. An edit that cannot be entered stops the export or the
      save, and so does a value the cell's validation refuses at Stop, once its dialog shows:
      Univer reports such an edit as entered and takes the value back later, when the rule
      reads a cell or a formula, so the refused value went out. A value entered with Enter just
      before is waited for as well (`cell-entry.ts` keeps the answers from the sheet's start).
      The save is called off without a message of its own, as the dialog gives the reason. The
      rule's answer is waited for 30 seconds at most, and not in Manual calculation, where it
      may never come. The workspace control replies `busy` to an export until the person
      finishes the entry and validation answers
      (`control-hooks.test.ts`, `the workspace control refuses export during a cell entry`).
      Acceptance (unit, `apps/sheets/tests/csv-export.test.ts`):
      `a cell still being edited is entered before Print and every export`,
      `an edit that cannot be entered stops the export`; (`apps/sheets/tests/edit-refused.test.ts`)
      `a value its rule refuses late is not entered`, `a value entered with Enter and refused late
stops a save at once after it, not a later one`, `in Manual calculation a rule that gets no
result holds nothing up`; (E2E, `e2e/web/sheets-data-validation.spec.ts`) `an open entry its rule
refuses stops the export, though the limit is in a cell`; (E2E,
      `e2e/web/sheets-output.spec.ts`) `a value typed but not entered is in the print and in an
export, with its formula`.
    - An export through the workspace control and an AI's or a batch's Save As CSV, TSV
      or JSON (`agent: true`; conversions.md 10.3) never refuse a partly loaded workbook:
      they start the full load when none runs (Load entire workbook, `fullLoad` in the
      chrome actions), wait for it, then run. Acceptance: `an export through the
workspace control waits for the full load` (`apps/sheets/tests/control-hooks.test.ts`),
      `Save As CSV with agent asks nothing` (`apps/sheets/tests/web-bridge.test.ts`; it
      waits for the full load first).
    - File › Print and Ctrl/⌘P lay the active sheet out with `print-html.ts` (print
      area, print titles, scaling and fit-to-page, headers and footers with their
      pictures, gridlines, headings, charts and pictures), then cut it into fixed
      paper-size pages (`src/web/print-pages.ts`): rows never split, the heading strip
      and title rows and columns repeat on every page. Visible title columns take
      space on the left even outside the print area and count towards fit to width.
      The file can centre each page of cells horizontally or vertically within the
      margins, or both. Each print area starts a new page (the same
      rule as the fit-to-page scale, `pageStarts` in `print-scale.ts`), and the header
      and footer are filled in per page, with the first-page and even-page variants and
      the page number and count. A right-to-left sheet is laid out and cut from the right, as
      the grid shows it: column A, the row headings and charts stand from the right edge, and
      text runs on into the next columns at its left (`a right-to-left sheet on paper`,
      `print-pages.test.ts`); Export HTML has it too. On every sheet a cell reads from the
      side of its first letter, and general text stands there, as in the grid. In Print and Export PDF, `&F` includes the source file extension
      (`ribbon-layout-page-setup.test.ts`, `&F prints the workbook name including its extension in headers and footers`).
      The path code `&Z` prints nothing, as a web page is never told a folder. The Header & Footer
      dialog shows field codes, `&Z` with them, but no formatting codes; a section whose text is
      the file's keeps the file's formatting codes when another section is edited, by the dialog,
      the assistant or the CLI, unless all would pass Excel's 255 characters
      (`glad/header-footer.ts`; test `keeps the codes of the sections whose text did not change`,
      `xlsx-page-setup.test.ts`).
      The pages print from a hidden, script-less iframe with
      `window.print()`, with `@page` set to the paper size and no browser margins. The
      browser does not report a cancelled print dialog, so the status says the job was
      sent.
    - **Fonts and numbers of headers.** The font codes of a header or footer print: font and style,
      size, colour, bold, italic, underline, double underline, strikethrough, superscript and
      subscript. A theme colour prints black. A section whose text the person changed prints without
      them, as it is saved. A first page number of the file (`firstPageNumber` with
      `useFirstPageNumber`) starts `&P` and decides which pages are even; `&N` stays the number of
      pages. Acceptance (unit): `the font codes style the text after them`, `prints the formats of
the file in every section whose text is still its own` (`print-settings.test.ts`), `page numbers
start where the file says, and tell the even pages` (`print-pages.test.ts`).
    - **Title rows inside the printed rows.** Title rows below the first printed row stay in their
      place there and repeat only on the pages after them, as in Excel: with row 3 as the title,
      page 1 has rows 1, 2, 3, 4 and page 2 starts with row 3. Pages before them have none, and
      neither has a print area that ends above them; title rows above the print area repeat on all
      its pages. The page count and the fit-to-page scale count each page's own head. Title columns
      follow the same rule across: those to the right of an area's first column stay in their place
      and repeat only on the pages after them. Acceptance (unit,
      `print-pages.test.ts`): `title columns inside the print area stay in their place and repeat on
the pages after them`, `title rows below the first row stay in their place and repeat on the
pages after them`, `pages before the title rows and an area that ends above them have none`,
      `fit to page counts title rows below the first row once on the first page`.
    - File › Export PDF writes the same pages with real text (`packages/pdf-text`,
      shared with Docs; `pdf-lib`, loaded only when the user exports). Each page is a
      picture of everything but the text (`@gladoffice/pdf-text/page-svg`: the print
      frame's markup and stylesheets in a foreignObject SVG, drawn at twice the CSS pixel density into a JPEG in the app's own document by
      `pagePicture`, shared with Docs: fills, borders, gridlines, charts and pictures
      stay exact), with the text drawn
      over it as PDF text in the fonts the sheet uses: selectable, searchable and sharp
      at any zoom. Each face is embedded once, cut by HarfBuzz's hb-subset (a 0.6 MB
      wasm, loaded on export) to the characters the document draws; pdf-lib's own
      subsetting is not used, as it leaves some faces' glyphs empty. Each word
      sits where the browser laid it out (its width matched with the text's horizontal
      scale), clipped to its cell; text cut away by a clip or outside the page is not
      read as text. The fonts come from `sfntBytes` (GladOffice fonts, and granted
      device fonts whose license allows embedding; [fonts.md](../fonts.md)); a family
      without bytes uses the metric-compatible Liberation or Carlito face and the status
      message names it, and characters a face lacks fall back to the next family, then
      to the GladOffice Noto Sans CJK families.
      Text no embedded face can draw, rotated or vertical text, and text in charts
      stays in the picture.
    - Print and Export PDF lay out at most 50,000 cells (`MAX_PRINT_CELLS` in
      `print-html.ts`, summed over the print areas, or the used range without one, hidden rows
      and columns left out): the
      layout is one HTML string and the PDF export a picture per page, so the limit
      guards memory. A larger range prints nothing and the status names both numbers
      ("The print range has 51,000 cells; Print and Export PDF lay out at most 50,000. Set
      a smaller print area on the Page Layout tab."); nothing is cut silently. Acceptance
      (unit, `apps/sheets/tests/print-cells.test.ts`):
      `a print range over 50,000 cells is refused with its cell count`.
    - **Sides of a cell on paper.** Without an alignment of its own a cell stands where the grid
      has it: a number, a date and a numeric result on the right, whatever their format, a text
      and a formula shown in its cell on the left. Acceptance (unit,
      `apps/sheets/tests/print-cells.test.ts`): `a formatted number, date or result stands on the
right, a formula shown in its cell on the left`.
    - **Hidden rows and columns on paper.** Print, Export PDF and Export HTML leave out
      hidden rows and columns and the rows a filter hides, as Excel does (they went out as
      ordinary ones until 2026-12-24, salaries in a hidden column included): no cell, no
      heading letter or number, no height or width in the pages and the fit-to-page
      scale. A hidden title row does not repeat. A merge spans the rows and columns that
      are left and keeps its text when its first row or column is hidden. A chart or picture
      over hidden rows or columns shrinks by them, on the screen too, and is not there when
      nothing else is under it; it is measured again when lines are resized, hidden, shown or
      filtered, and before each print (`ribbon-layout-page-setup.test.ts`, `charts are measured again before a print, as a
filter resizes none`); a picture then reads its bytes again and the print waits for them, 15
      seconds at most (`print-visuals.test.ts`, `a print waits for a picture that is still loading,
but not for ever`). One set not to size with the cells (`editAs` `oneCell` or `absolute`)
      keeps its size, starts at the next line that prints when its own is hidden, and the paper
      reaches as far as it does. Its size, on screen too, is measured once, when its rows are
      loaded: what the file's markers span without the lines the file hides, as Excel saves the
      end marker with those counted as nothing. An offset inside a hidden line is nothing too, and
      a save writes it as 0, also for one moved by hand. If the assistant hides rows before the sheet
      is first shown, the picture is measured before they disappear
      (`a picture keeps its size when the assistant hides rows before first display`).
      Lines hidden, filtered out, inserted or given
      another size later leave it, and a move or resize by hand writes markers that give it back
      (`kept-visual-size.test.ts`). A resize writes the new size into the drawing itself as well,
      which programs that do not read the markers draw (`a resized picture says its size in the
file beside its anchor, a moved one keeps it`). A hand resize of a one-cell anchor saves both markers with
      `editAs="oneCell"` so it still moves with its cell and keeps the new size
      (`resizing a one-cell picture saves both corners and keeps its placement mode`). One set neither to move nor to size (`absolute`) also keeps its
      distance from the corner of the sheet, whatever happens to the lines before it
      (`a picture set neither to move nor to size stays where it is on the sheet`). It is measured
      when all rows above it are loaded; until then it stands with its cell. A save does the same
      for one nobody moved when lines under it (or, for a fixed one, before it) were hidden, shown,
      filtered or resized and its own ends no longer give that size. The same holds for a
      group's outer frame and for slicers (`a group and a slicer keep their end markers at the
same height after hiding rows`). Print and PDF expect only the group's children
      (`a group prints its contents without a missing visual warning`). Every other drawing stays as it is (`kept-size-save.test.ts`,
      `the save leaves the ends of a picture alone while its own
still give its size`). A turned shape that sizes with its cells
      keeps its size and place on screen when lines under it are hidden (`a turned shape stays
where it is when lines under it are hidden`). A print area of hidden cells alone gets no page; with nothing left, Print
      says there is nothing to print, and Export HTML writes the sheet's heading without a
      table. The 50,000-cell limit counts only the cells that print, for Export HTML too. Export CSV, Export TSV and
      Save As CSV, TSV or JSON keep hidden rows and columns, as Excel's CSV does: they carry
      the sheet's data, not its page. The CLI and MCP follow the same rule (conversions.md,
      Export HTML). `apps/sheets/src/renderer/print-lines.ts`. Acceptance (unit,
      `apps/sheets/tests/print-hidden.test.ts`):
      `hidden rows and columns stay out of Print, Export PDF and Export HTML`,
      `rows a filter hides stay out of the print`,
      `headings name the rows and columns that print, and hidden title rows do not repeat`,
      `a merge spans the rows and columns that print and keeps its text`,
      `a hidden area prints no page, and a sheet hidden whole prints nothing`,
      `fit to page counts the rows and columns that print`,
      `only the cells that print count against the limit of 50,000`,
      `a chart shrinks by the hidden rows and columns under it and goes with them`,
      `text in a hidden row or column adds no column for its run-on`,
      `Page Break Preview gives hidden rows and columns no size` (they took their full size
      there until 2026-12-24).
    - **A chart that is not ready.** Print, Export PDF and the AI's printed render wait 3
      seconds for installation, then up to 2 seconds for layout. They wait up to 15 seconds
      for charts still mounting or reading their series and for picture bytes still loading
      (`a print waits for a chart's data past two seconds`,
      `a ready chart gives a hairline no extra time`), then go on
      without the ones still missing. The status after the print or export says so, as do the
      notice of an agent's export and the text of the AI's render; until 2026-12-24 nothing did.
      One outside the print area is not counted.
      Print, Export PDF and the AI's render (`render shows the AI a range laid out as printed`) ask for the sheet's
      objects to be put in again and wait for that install, however many it brings; a sheet
      whose objects were never put in, as in a workbook just opened for a conversion, gets 15
      seconds instead of 3. From 2026-12-24 to 2026-12-25 such a sheet was not waited for, and
      the CLI's PDF had no chart. Acceptance (unit,
      `apps/sheets/tests/ribbon-layout-page-setup.test.ts`): `a chart that is not ready is said
to be missing from Print and Export PDF, unless it is outside the print area`, `a print waits
for the install it asked for: the first one, one that comes after charts were there, and one
that brings none`; (`packages/cli/tests/office-export.test.ts`): `an Excel PDF has the charts of
every sheet and no notice`.
    - **Paper of a sheet that names none.** A sheet whose file has no paper size, and none
      chosen on Page Layout › Size, uses the Region's paper (Letter or A4; shell.md, Region) in
      Print, Export PDF, the AI's printed render and Page Break Preview; it was always A4 until
      2026-12-24. Nothing is written to the file for it. Acceptance (unit):
      `a sheet without a paper size prints on the region's paper`
      (`apps/sheets/tests/print-settings.test.ts`), `defaults to the region's paper, portrait
with normal margins` (`apps/sheets/tests/page-break-preview.test.ts`); (E2E,
      `e2e/web/sheets-output.spec.ts`) `File › Export PDF saves one PDF page per print page`.
    - **Manual page breaks on paper.** Print, Export PDF and the AI's printed render start a
      page at each manual page break, across and down: the file's, moved with the rows and
      columns inserted or removed since, and those of Page Layout › Breaks (they showed in
      Page Break Preview only until 2026-12-24). The break counts for the first printed row
      or column from it on, so one on a hidden row still breaks; one before or after the
      print area, or at its first row, adds no blank page. While the sheet is fitted to
      pages the manual breaks are ignored, as in Excel. Acceptance (unit,
      `apps/sheets/tests/print-pages.test.ts`): `a manual page break starts a page, down and
across`, `a manual page break outside the printed rows adds no page`, `a manual page break on
a hidden row starts the page at the next row that prints`;
      (`apps/sheets/tests/ribbon-layout-page-setup.test.ts`) `the file's page breaks and the
user's reach the print, but not with fit to pages`.
    - The print layout keeps Excel's cell geometry (checked against Excel 2024's PDFs of
      `fixtures/sheets/02` and `03`, 2026-11-03): every column is exactly its sheet
      width (the table is as wide as its columns, so long text never widens a column);
      columns that do not fit across the page go to further pages, down then over
      by default or over then down when the file specifies it (each page shows whole columns; a column wider than the
      page gets a page of its own, cut at the margin); a text cell that is not wrapped
      runs on into empty neighbours as on screen (left-aligned and general text to the
      right, right-aligned to the left, centred both ways; up to the first cell with
      content, and never past the print area), and is clipped only there; numbers stay
      in their cell. An indent is left padding, or right padding on a right-aligned cell
      (one step is `INDENT_STEP_PX`, as on screen). A rich-text cell prints its runs
      with their colour, weight, slant, size, family, underline, strike-through and
      superscript or subscript.
    - **Text running past the last column** (2026-11-12, checked against Excel 2024's
      PDF of `fixtures/sheets/02`): with no print area, the printed range does not stop
      at the last column with content. When a row's last text cell runs on to the right
      (the run-on rule above: not wrapped, not a number, not fill, justify or
      distributed, not rotated, in a row without merges; left-aligned, general or centred), the range's last
      column moves right until it covers that text: the text's right end is the cell's
      left edge plus the left padding (3pt), the indent and the text's width, or for
      centred text the cell's centre plus half the width; widths come from the grid's
      own measure (`FontCache`, each rich-text run in its own font). The added columns
      are ordinary print columns: they follow the same page order, so the
      text is clipped at the page's last whole column and its tail prints at the same
      place on the page to the right (02's 20 pt row: `lazy dog` on Excel's second page
      across). Fit-to-width scales the extended range. The used range always starts at
      column A, so text running on to the left (right-aligned or centred) never extends
      it. A print area is printed as set: text is clipped at its edge. Excel 2024
      itself drops the tails of 02's Georgia and Note rows from its second page while
      printing the 20 pt row's; we print every tail.
      Acceptance (unit, `apps/sheets/tests/print-cells.test.ts`):
      `text running past the last column extends the printed columns to cover it`,
      `a print area is not extended for text running past it`;
      (`apps/sheets/tests/print-pages.test.ts`)
      `text running past the page prints its tail on the page to the right`;
      (E2E Chromium, `e2e/web/sheets-output.spec.ts`)
      `Export PDF prints fixture 02's overflowing text on a second page across`.
    - Horizontal `fill` repeats complete copies of the displayed text within the cell;
      horizontal `justify` wraps even without `wrapText` and justifies all but the last
      line. Empty list-validation cells permit neighbouring text to overflow, as Excel
      2024 shows in fixtures 03 and 16. Distributed alignment is the next item.
      Acceptance (unit, `apps/sheets/tests/print-cells.test.ts`):
      `fixture 03 fill repeats across the grid cell and follows column resizing`,
      `fixture 03 justify wraps and justifies the grid text without wrapText`,
      `fixture 03 fill and justify print as in Excel`,
      `fixture 16 A6 overflows across empty list-validation cells in the grid and print`.
    - **Distributed alignment** (owner decision, 2026-11-10, reversing 2026-11-04: Excel
      has it, so Sheets has it). Horizontal `distributed` (Excel's "Distributed
      (Indent)", `<alignment horizontal="distributed" indent="n" justifyLastLine="1"/>`)
      and vertical `distributed` (`vertical="distributed"`), as Excel 2024 draws them
      (fixture 03 B11 in Excel's PDF: `Aligned` at the left edge, `text` at the right):
      - The text wraps at the cell width even without `wrapText` (as with `justify`), at
        spaces and between CJK characters; manual line breaks are kept. Each line is cut
        into units: a CJK character (Han, kana, Hangul, full-width forms) is a unit of
        its own, any other run of characters up to a space is one word. Every line,
        the last one too, spreads its units over the inner width: the first unit at the
        left edge, the last at the right edge, equal gaps between them; a line of one unit
        is centred. The indent applies on both sides.
      - `justifyLastLine` (Excel's "Justify distributed", the Japanese Excel's "add space
        before and after") puts half a gap before the first unit and after the last one as
        well, so each unit sits centred in an equal share of the line. Excel offers it only
        at indent 0. No public Excel document describes it further; this follows the
        Japanese label and ECMA-376 §18.8.1 (it is "typical for East Asian alignments").
      - Vertical `distributed` wraps the same way and spreads the lines over the cell
        height: the first line at the top, the last at the bottom, equal gaps between;
        one line is centred. The horizontal alignment of each line is the cell's own.
      - The grid (`apps/sheets/src/renderer/distributed-align.ts`) draws these cells
        itself, in the cell's font and colour, with underline and strike-through; a
        rich-text cell is drawn in its first run's font. Rotated text keeps Univer's
        drawing (vertical `distributed` centred). The print table and PDF place the same
        lines and units (the layout is shared), so the PDF's text sits where the grid
        draws it. CSV export writes values only, so alignment does not reach it.
      - The file round-trips `horizontal="distributed"`, `vertical="distributed"`, the
        indent and `justifyLastLine` (read by the engine, `CellStyle::justify_last_line`,
        and written back by the gateway; a cell whose alignment is edited away from
        distributed keeps a carried `justifyLastLine` untouched as before). In Univer's
        style `ht` 6 is distributed, the GladOffice value `ht` 7 is distributed with
        `justifyLastLine`, and the GladOffice value `vt` 4 is vertical distributed.
      - Format Cells › Alignment offers Horizontal "Distributed (Indent)", Vertical
        "Distributed" and the "Justify distributed" check box, enabled only while
        Horizontal is "Distributed (Indent)" and the indent is 0, as in Excel. The ribbon
        gets no new button (Excel has none).
        Acceptance (unit, `apps/sheets/tests/distributed-align.test.ts`):
        `a Latin line puts its first word at the left edge and its last at the right`,
        `a single word is centred`,
        `CJK text spreads one character at a time`,
        `the indent narrows the line on both sides`,
        `justifyLastLine puts half a gap before the first unit and after the last`,
        `distributed text wraps at the cell width and every line is spread`,
        `vertical distributed puts the first line at the top and the last at the bottom`,
        `vertical distributed centres a single line`,
        `the grid draws a distributed cell unit by unit`;
        (`apps/sheets/tests/print-cells.test.ts`)
        `fixture 03 distributed prints its first word at the left edge and its last at the right`,
        `fixture 31 vertical distributed spreads its lines from the top to the bottom`;
        (`apps/sheets/tests/vertical-alignment-import.test.ts`)
        `keeps vertical distributed for the distributed drawing, which wraps`,
        `maps horizontal distributed and justifyLastLine`;
        (`apps/sheets/tests/edit-journal.test.ts`)
        `maps distributed alignment and justify distributed both ways`;
        (`apps/sheets/tests/format-cells.test.ts`)
        `Format Cells emits vertical distributed and justify distributed`;
        (`apps/sheets/tests/xlsx-alignment-carry.test.ts`)
        `distributed alignment round-trips with indent and justifyLastLine`;
        (Rust, `tests.rs`) `parses_distributed_alignment_with_justify_last_line`;
        (E2E Chromium, `e2e/web/sheets-distributed.spec.ts`)
        `the distributed fixture opens and Format Cells sets distributed alignment`.
    - Insert › Screenshot asks the browser for a screen, window or tab
      (`getDisplayMedia`), takes one frame and inserts it as a picture at the active
      cell, through the same path as Insert › Pictures. Pictures, pastes, drops and
      screenshots keep their sheet and cell through capture and decoding. Closing the
      picker or removing the target sheet or workbook leaves the workbook unchanged.
      Charts and PivotCharts also stop if the workbook closes during the data read
      (`a chart read that outlives its workbook adds nothing`,
      `a PivotChart read that outlives its workbook adds nothing`).
      A WebP or AVIF becomes a PNG or JPEG on its way in (architecture.md, Office compatibility
      on save, pictures).
      Unit: `a WebP picture goes into the workbook as a PNG, and one that cannot be drawn is refused`,
      `a pasted picture keeps its sheet and cell while decoding`,
      `a screenshot keeps the cell chosen before capture`.
  - Acceptance (E2E, `e2e/web/sheets-output.spec.ts`):
    `File › Export CSV saves the active sheet as <stem>.csv`,
    `Ctrl+P and File › Print print the sheet's pages, not the app`,
    `File › Export PDF saves one PDF page per print page` (and its text is real:
    pdf.js finds the first and last rows' text in the PDF); unit
    (`packages/pdf-text/tests`): `draws words as real, embedded text` (every drawn
    character has an outline in its embedded face),
    `reads only the words visible on the page and hides only those`,
    `draws the page picture in this document until two drawings match`.
    `Insert › Screenshot inserts the captured screen as a picture`,
    `Insert › Screenshot does nothing when the picker is closed`.
  - Acceptance (unit, `apps/sheets/tests/print-pages.test.ts`):
    `pageStarts breaks pages where countPages counts them`,
    `print pages repeat the title rows on every page`,
    `a merge across a page break keeps its cells on the next page`,
    `print pages fill in the page number and page count`,
    `first-page and even-page headers replace the default one`,
    `paper size follows the orientation`,
    `columns that do not fit across the page print on further pages, down then over`,
    `file titles repeat at the left of centred pages in across-first order`,
    `fit to width reserves title columns on each page`;
    `print-cells.test.ts` ›
    `the print table is exactly as wide as its columns`,
    `unwrapped text runs on into empty neighbours and stops at content`,
    `right-aligned and indented cells keep their alignment and padding`,
    `a rich-text cell prints its runs with colour and subscript`,
    `fixture 03's cells print in their columns` and
    `fixture 02's rich text prints its runs`
    (the cells of `fixtures/sheets/02` and `03` as the engine opens them);
    `global-shortcuts.test.ts` ›
    `Ctrl/⌘P prints the workbook`.
- **Formula storage forms (2026-11-03, checked in Excel 2024):** the formula bar, the
  engine and every other reader see a formula as Excel shows it, and the file stores it
  as Excel writes it. On open the engine turns `_xlfn.ANCHORARRAY(F2)` into `F2#`,
  `_xlfn.SINGLE(x)` into `@x` (`@(x)` when `x` is more than one reference or call), and
  drops the `_xlpm.` of `LET`/`LAMBDA` parameters, besides the `_xlfn.` / `_xlws.` markers
  it already drops (`strip_future_function_markers`,
  `apps/sheets/native/xlsx-engine/src/worksheet.rs`). On save the gateway restores the
  `_xlfn.` markers of edited cells, and the Office compatibility repair
  (architecture.md → Office compatibility on save) writes the spill reference, `@` and
  the parameters in file form. Acceptance (Rust, `tests.rs`):
  `spill and implicit intersection storage forms read as Excel shows them`,
  `let and lambda parameters read without _xlpm`; and the repair's tests.
- **Dynamic-array marking on save (2026-11-06):** Excel 365 spills a stored formula only
  when it is marked as a dynamic array (`t="array"` on the `<f>`, `cm="1"` on the cell).
  The gateway marks an edited formula that calls a spilling function (FILTER, SORT,
  UNIQUE, SEQUENCE…) and one whose own result is a spill reference: `F2#`, `Sheet1!F2#`,
  `F2#*2` (a spill reference outside every function call). A spill reference only read
  by a function, as in `ROWS(F2#)`, stays an ordinary formula. The text does not always tell
  (`=Price*2`, `=Items[Cost]`), so the editor also says which written formulas fill
  more cells than their own, or would if nothing stood in the way (`spills` of a cell edit,
  `spillFinder` in `save-actions.ts`). The CLI and MCP set `spills` when the text tells
  (`fillsUnmarked`, as in `=B2:B5*2` or `=ROUND(B2:B5,1)`). A sum over the range, a range
  given to a LAMBDA (`=LAMBDA(a,SUM(a))(A1:A3)`) or an explicit intersection with `@` stays an
  ordinary formula. When another cell written in the same batch stands in the results of such a
  formula, the warning `formula_error` names it with `#SPILL!`, and the file is written as asked.
  Only where the text leaves no doubt of the size (`sureExtent`: ranges, cells, numbers and texts
  with operators between them), and not in a batch that inserts or deletes lines: a warning too
  few is acceptable, a wrong one is not.
  An edit to a fixed array keeps its original `ref` even when the grid reports a spill.
  A dynamic array that still spills keeps its cell metadata.
  Acceptance (`packages/xlsx-gateway/tests/glad/spill-rule.test.ts`)
  `a formula that fills more cells without a spilling function is told, one value never`;
  `the size of a result is told only when the text leaves no doubt`;
  (`packages/cli/tests/xlsx-recalculation.test.ts`) `a written formula that fills more cells is saved as a dynamic array`,
  `sheet apply names the arrays that another write of the batch blocks, and no others`.
  Acceptance (`packages/xlsx-gateway/tests/formula-shift.test.ts`):
  `a formula whose result is a spill reference is marked as a dynamic array`,
  `a spill reference inside a function call does not mark the formula`;
  (`apps/sheets/tests/formula-gate-live.test.ts`)
  `a formula typed here that fills more cells than its own does so in the file`,
  `editing an array preserves its fixed range or dynamic marker`.
- **Formula results in the saved file (coordinator decision after Codex review 9,
  2026-12-05; replaces the owner decision of 2026-11-13 to cache engine results):** a
  save never writes an engine-computed value into a cell's `<v>`, in the editor and in
  the CLI alike. Nine review rounds showed that no rule for which engine results are
  safe to cache (dependency tracking, engine gaps, arrays, data tables, 1904 dates,
  number tolerance) stays correct: the local engine is not Excel, and a plausible wrong
  number in the file is worse than none. The editor still computes and shows results
  with its engines; only the file is affected.
  - **One rule, one function.** A save that changes anything formulas may read leaves
    every formula cell of every worksheet without its cached value except a formula
    that reads other workbooks and nothing of this one, whose file result stays. For the rest, its `<v>` and the `t`
    that typed that value are removed, the formula is kept. So are the cells of every
    array and data-table range (`<f t="array" ref>`, `<f t="dataTable" ref>`: legacy
    arrays, dynamic-array spills, data-table results), whose values come from that
    formula. The editor keeps the stored results of held formulas and arrays
    (Held values below).
    `<calcPr fullCalcOnLoad="1">` is set, a new `calcPr` written in schema order
    (CT_Workbook: after `sheets`, `functionGroups`, `externalReferences` and
    `definedNames`, before `oleSize` and the rest). A save that changes only formatting
    or metadata keeps every `<v>` byte for byte. The function is the gateway's
    `formulaResultsRemoved` (`packages/xlsx-gateway/src/glad/formula-results.ts`),
    used by the editor's save (`apps/sheets/src/web/bridge.ts`, after the last phase of a
    save, recovery captures included; a split save remembers whether its first phase
    changed values, and forgets it when the session closes) and by every xlsx the CLI
    writes.
  - **One classifier (Codex review 10).** `SAVE_OPERATIONS` in the same module lists every
    kind of save operation as value-changing or format-only, and both the editor
    (`saveOperations` of a save request) and the CLI (`cliSaveOperations` of a batch) map
    their requests onto it; a save is value-changing when any of its operations is.
    Value-changing: a cell value or formula, a constant fill, inserting, removing or moving
    rows or columns, merging or unmerging cells, hiding or showing rows or columns,
    grouping (outline levels and collapsing), filters, adding, duplicating, removing,
    renaming or reordering sheets, defined names, tables, pivots (added, refreshed or
    relaid out) and hyperlinks. Hidden rows count because `SUBTOTAL(10x, …)` and
    `AGGREGATE` skip them (Codex review 11). Format-only: a cell's formatting, row height,
    column width, whole-column formats, where a group's summary stands, hiding a sheet, charts, pictures and shapes,
    sparklines, conditional formats, data validation, notes, page setup, protection,
    protected ranges, the theme and document properties.
  - **Canonical parts, or no save (round 12, coordinator decision after Codex review
    11).** Every part a save touches (the workbook, its relationships, the package's
    relationships and every worksheet) is read through one strict tokenizer,
    `canonicalPart` (`packages/xlsx-gateway/src/glad/canonical-xml.ts`, on the tag
    reader `@gladoffice/platform/xml-tag`). It either gives the part's canonical spelling or
    refuses. Canonical: an XML declaration at the start and nothing else of the kind (no
    comment, processing instruction or DOCTYPE in the part); no SpreadsheetML element at any
    depth inside `mc:AlternateContent` (`sheetData`, `calcPr`, `f`, …: a Fallback the save
    does not edit would disagree with its Choice; Codex review 12), except the object
    markup Excel writes that way and no save rewrites inside: SpreadsheetML `oleObjects`,
    `oleObject`, `controls`, `control` with what they hold (the structure pass moves an
    object's anchors in both branches) and `legacyDrawing`, matched by namespace and
    local name together (an extension's `ext:control` is no object); a cell, formula,
    value or inline string (`c`, `f`, `v`, `is`) refuses there even inside an object
    (Codex review 13). An AlternateContent around other vocabularies only
    is read (Excel's `x15ac:absPath`, in 997 of the 3,200 corpus workbooks; a changed save
    drops that one, office-hidden-data.md, Every changed save). The rule
    refuses 2 corpus worksheets (a data validation's formula in a Fallback) and keeps the
    16 with check boxes and the 4 with comments; the whole scan refuses 14 of 3,200 files;
    SpreadsheetML (Transitional or Strict) only as
    the default namespace, never on a prefix; end tags without whitespace; every
    attribute written `name="value"`, character references decoded and written again
    the one way; CDATA as escaped text. The planner and the removal pass read only that
    spelling, so no later step meets a variant it could misread. A save of a part that
    cannot be made canonical refuses with a message naming the part and the reason:
    "This workbook uses XML features GladOffice can't safely rewrite (…); save it as a
    new copy from Excel, or remove them, and try again." It is never saved best-effort.
    The handlers for single variants (prefix restoration, quote variants, a `calcPr`
    inside `mc:AlternateContent`) are deleted. Excel, LibreOffice and Google Sheets write
    canonical parts; a workbook written with SpreadsheetML on a prefix (some generators
    built on the Open XML SDK) opens and reads as before, and a save refuses until it is
    saved again from Excel.
  - **The workbook and its relationships as the writers take them (build-26 coordinator
    decision, 2026-12-05).** The values pass reads the worksheets exactly, so only they
    keep the refusal above. The workbook part, its relationships and the package's are
    read through `packagePart` (canonical-xml.ts): their canonical spelling where they have
    one; else, when all that stands in the way is a comment or processing instruction, a
    SpreadsheetML or relationships element on a prefix, or a defined name inside
    `mc:AlternateContent`, the part as written (with the upstream prefix normalization when
    it holds no comment), for the namespace-aware writers of fix/b39-integration
    (`xlsx-workbook-xml.ts`, `@gladoffice/ooxml-repair/opc`), which edit it by span and
    never read a commented element. Anything else there (a DOCTYPE, markup the reader
    cannot read, a sheet list inside `mc:AlternateContent`) still refuses, and so does a
    part stored twice in different letter case. Tests
    (`apps/sheets/tests/xlsx-package-parts.test.ts`):
    `a comment and a processing instruction in the workbook and its relationships`,
    `prefixed package relationships`, `defined names inside mc:AlternateContent`; (unit,
    `packages/xlsx-gateway/tests/canonical-xml.test.ts`)
    `packagePart keeps what the writers handle and refuses the rest`.
  - **Only a save that writes values refuses (build-26 coordinator decision,
    2026-12-05).** The refusals above apply to a save that changes what formulas may read
    (`SAVE_OPERATIONS`; the planner's `writesValues` counts a cell value or formula, a
    constant fill, a row or column operation the classifier counts as value-changing, a
    sheet plan that renames, adds or removes a sheet or whose tab order differs element by
    element from the file's (3D references and names may read the order; one that only
    hides or shows sheets does not count), defined names, a filter, a hyperlink, a table or
    a pivot), because the
    values pass must read those parts exactly. Any other save (a plain save, cell formats,
    row heights, column widths and styles, and the other format-only requests) reads a part
    the canonical reader refuses as the namespace-aware writers always took it, with the
    upstream prefix normalization, and resolves the package's relationships as a read does
    when the strict resolver refuses them (the workbook at `xl/workbook.xml`), so those
    saves go through as before the canonical reader. A part stored twice in different
    letter case refuses every save. Corpus: the plain save and the save of a bold A1 give
    the same results as fix/b39-integration on every refused file except the one with a
    part stored twice. Tests (`packages/xlsx-gateway/tests/non-value-saves.test.ts`), for a
    prefixed worksheet, a `formula1` inside `mc:AlternateContent`, a worksheet comment, cell
    metadata whose target names no part and package relationships that name no
    workbook: `a plain save goes through`, `a bold A1 saves, the value kept`,
    `a value edit refuses`; and
    `a part stored twice in different letter case refuses even a plain save`,
    `that only hides a sheet, the tab order as it was, saves as the writers always did`,
    `that reorders the sheets reads the package strictly and refuses it`.
  - **A refused workbook is never saved in place (owner decision, 2026-12-05).** When the
    canonical reader refuses a save, the file on disk stays as it was and Save As is
    offered instead: the editor marks the failure as refused (`SaveRefusedError`, from the
    `NonCanonicalPart` text, which is all that crosses the engine worker), and the shell's
    "Could not save" notice of a Save (not a Save As, not a recovery copy) carries a Save As
    action. Every workbook format (xlsx, xlsm, .gladsheet, ods, xls) is written from the same
    edit of the original package, so a Save As in one of them refuses the same way while the
    edit needs that part; what writes is CSV, TSV or JSON (the active sheet's values), or a
    copy the user re-saves from Excel, as the message says. Tests:
    `apps/sheets/tests/save-refused.test.ts` › `a save the canonical reader refuses is marked as refused`;
    `apps/web/tests/save-cancellation.test.ts` › `a refused save crosses the frame as refused`;
    `apps/web/tests/save-state.test.ts` › `a refused save keeps the file and its notice offers Save As`.
    **Said on opening too (2026-12-31).** A package whose relationships leave in doubt which part
    is the workbook or a sheet (no `_rels/.rels`, a relationship id twice) opens, but no value can
    be changed in it: a message says so once the first cells show, in place of the first save
    (`packageRefusal`, asked in the engine worker with the sheets that cannot be duplicated), and
    `sheet check` reports `broken_package`. A worksheet written in a way the reader refuses is still
    named by the save only: finding it takes a pass over every sheet. Size: about 40 lines. Test:
    `apps/sheets/tests/copy-problems.test.ts` › `says that no save can change a workbook whose package is damaged`.
    `mc:AlternateContent`, OLE objects, form controls and `legacyDrawing`
    markup the writers do not model are kept as written in every save that goes through.
  - **Relationships:** every relationship, the package's `officeDocument` one included,
    is resolved through the same tokenizer and one resolver (`relationshipTargets`), and
    every lookup of the workbook, its worksheets and a sheet's part (the planner, the
    cross-sheet pass, the removal pass, sheet renames) goes through one function,
    `workbookParts` (`packages/xlsx-gateway/src/glad/workbook-parts.ts`): relationship
    types match exactly (Transitional or Strict `officeDocument` and `worksheet`, never by
    suffix) and a sheet's id is read in the Office relationships namespace under whatever
    prefix binds it, never by the spelling `r:id` (a hand-written part that declares no
    namespace at all has its ids on an unbound prefix, taken only there); a sheet with two
    such ids, two sheets of one name or two sheets sharing one part refuse (Codex review
    12). Chart, dialog and macro sheets (macro sheets also under Microsoft's
    `xlMacrosheet` and `xlIntlMacrosheet` types) are found by name the same way; only
    worksheets lose formula values. The sheet list is the `<sheet>` elements that are
    direct children of the workbook's one top-level `<sheets>`; others are ignored, and a
    `<sheets>` inside `mc:AlternateContent` is read as it is but refuses a save (Codex
    review 13). A read takes the workbook as it is (`workbookParts` with `read`: no
    canonical check of any part, the package's relationships included; what does not
    resolve is skipped), so a workbook the save refuses still opens and reads. Each read
    or save resolves the workbook once (one case-folded index of the entries) and passes
    that to every lookup: the reader's sheet loop (`readBasicWorkbook` iterates the
    resolver's sheet list, never a pattern of its own), the planner, the removal pass,
    the CLI's metadata reader (`readWorkbookMeta`) and `sheet check`, which read the
    gateway's own entries (names normalised as its reader sees them, a leading slash
    included) and so find the worksheet the writer edits whatever its letter case (Codex
    reviews 13 and 14). `sheet apply` opens the package once for the cells and the
    metadata; the CLI's readers (`sheet check`, the metadata reader, `sheet apply` and its
    `--dry-run`) decompress only the entries they read, with no CRC pass over every
    picture, and check the CRC of each entry they read, so a damaged worksheet refuses
    (Codex reviews 15 and 16). Every save pass (the removal pass, the cross-sheet
    pass) keys sheets by their part, never by their name: a sheet deleted and added again
    under one name in a batch is a new part with the batch's cells; a sheet the batch
    added or copied is registered (its relationship and `BatchCells.added`) before any
    pass reads the workbook (Codex review 13). A part the save adds is `sheet{k}.xml` with
    the smallest k for which no entry of the package is named `sheet{k}.xml` or
    `_rels/sheet{k}.xml.rels`, compared without regard to letter case and counting the
    parts this save removes; no number in another part's name is read, so a new sheet is
    never taken for a removed one nor given a leftover's relationships. A removed sheet
    takes its relationships part along whatever its letter case (Codex reviews 14 to 16).
    Only worksheets are edited: a cell edit on, or a duplicate of, a chart, dialog or macro
    sheet refuses naming the sheet; removing one is allowed. A tab's kind is the type of
    the relationship its own `<sheet>` names, never another relationship to the same part,
    and a part a tab names as another kind is no worksheet for any pass (Codex review 15). Sheet renames are by name by nature. Each target becomes a part path through
    `@gladoffice/platform/part-path` and is matched to a ZIP entry as Open Packaging
    Conventions match part names, without regard to letter case. A `..` above the root is
    dropped (RFC 3986, 5.2.4), as Office and LibreOffice read it: LibreOffice writes
    `../customXml/item1.xml` into `_rels/.rels`, which names `/customXml/item1.xml`. So no
    target leads out of the package. Two `officeDocument` relationships or two relationships
    with one `Id` refuse the save. So does the relationship of the workbook, a sheet or the
    cell metadata whose target names no part (a URL, a malformed escape), a missing entry or
    two entries that differ only in case; no part keeps its values silently. A relationship
    the save has no need of never refuses it, whatever its target, and is written as it
    stands. Tests: `packages/platform/tests/part-path.test.ts` › `a step above the root is
dropped, as RFC 3986 reads it, so no path leaves the package`;
    `packages/xlsx-gateway/tests/workbook-parts.test.ts` › `a relationship the save does not
need never refuses it, and stays as it is`, `a workbook, a worksheet or the cell metadata
whose target names no part refuses`.
  - **Large worksheets (Codex review 12):** a worksheet too large to read whole (past the
    engine's 64 MiB entry limit) is saved as before this feature: the streaming planner
    writes the edited rows and the removal pass leaves the part alone, its stored values
    with it; `fullCalcOnLoad` is set as on every changed save, so Excel recalculates on
    open. A value written inside an array formula's range there (its anchor or a cell it
    fills; the ranges come from a stream of the part, `arrayRanges` in the engine worker)
    refuses the save with a message naming the part and the sheet; no cleanup is tried
    (Codex review 13). The stream counts only a SpreadsheetML `<f>` inside `<sheetData>`
    with its own unprefixed `t` and `ref` (an extension's `vendor:f` or `vendor:t` is no
    array), keeps every XML token under the 64 MiB allocation limit as the row reader
    does, refuses what it would otherwise skip (a namespace declaration spelled with a
    character or entity reference, an element on an undeclared prefix inside
    `<sheetData>`, a worksheet with no SpreadsheetML `<sheetData>`; Codex review 15), and the edited cells are matched to the ranges in one sweep down the rows
    (ranges plus cells, never ranges times cells; Codex review 14). The band pass of rounds 11 and 12 is removed. The removal pass keeps only the
    ranges that can still hold a later cell, and a former range joins at its first row,
    so a sheet of many single-cell arrays or many former ranges costs one look per cell.
  - **Conversions (Codex reviews 10 and 11).** Whether a workbook's values are Excel's is
    a property of its source, not of the operations: a workbook opened from another
    format (ODS, xls, xlsb, Numbers, a `.gladsheet` with or without a cache sidecar; CSV,
    TSV and JSON open as values without formula results, so there is nothing to remove)
    saves to xlsx without any formula value on every save, a Save As with
    no edits and a formatting-only edit included, in the editor and in the CLI
    (`sheet apply book.gladsheet --out book.xlsx`, `convert`); in the CLI the engine's
    values then fill them (A brand-new CLI workbook gets the engine's values). The CLI builds the whole
    output, removal included, in memory and writes the destination once, so an
    interrupted command leaves the old file or the new one, never a mix; this holds for
    every command that writes a workbook (`sheet apply` with document properties,
    `create --header`), not only for `writeWorkbook`.
    For cell edits and formula value removal the CLI opens the package once, reads
    pending edits over the original parts and assembles the ZIP once. It copies untouched
    parts as stored, preserving their compressed bytes and timestamps.
    Acceptance includes `a write keeps an untouched part's stored bytes` and
    `sheet check reads a column of 150,000 numbers`.
  - **Manual calculation:** a workbook with `calcMode="manual"` keeps its mode and gets
    `fullCalcOnLoad` like any other. The CLI's `manual_calculation` warning states the
    facts only: the formulas are saved without values, the workbook calculates manually,
    and the values appear once the workbook is recalculated (F9, Ctrl+Alt+F9 for every
    formula); it promises no recalculation on open. Checking Excel's behaviour on
    Windows is an owner item (TODO.md).
  - **Readers without a formula engine** (previews, openpyxl or pandas reading values)
    see no value for the formulas of a changed workbook until a spreadsheet application
    saves it again. This is the accepted cost, except for a new workbook.
  - **A new CLI workbook has the engine's values** (decision 2026-12-05). A workbook `create`
    makes, and an .xlsx that `convert` or `sheet apply book.gladsheet --out book.xlsx` makes from another format, has no
    value Excel computed; each formula without one gets the local engine's (`fillNewWorkbook`,
    the values a PDF export shows), in memory before the one write. `fullCalcOnLoad` stays set.
    What the engine cannot compute stays without a value, never with a wrong one, and so does all
    that rests on it, directly or through others (`countedResults`): a function it lacks (also inside
    `IFERROR`; `CELL` and `INFO` count as lacking, as it computes them for some arguments only), a formula
    with an `_xHHHH_` escape, an error only the engine has (Excel's own errors are stored), and
    every formula of a workbook with array formulas or with such an escape in a text. A circle is 0
    (Circular formulas): `a new workbook has 0 for a circle, and no value beside a text with an escape`. `NOW`, `RAND` and the like keep
    the value of that moment until the file is recalculated. The report counts both:
    `engine_values` and `formulas_without_value`. An existing workbook gets none. Tests:
    `a new workbook leaves what the engine cannot compute without a value`, `a formula that hides
an engine gap, or reads one that does, gets no value`.
  - **Former spills come from the original sheet (round 12):** the array and data-table
    ranges are read from each worksheet as it was before the save, mapped through the
    batch's row and column inserts, removals and moves, and applied by the one removal
    function on every path (the ordinary save, the large-worksheet bands, saves with
    structural edits; `formulaResultsRemoved` with the batch's written cells). Every cell
    inside such a range that is not its anchor and that the batch did not write loses
    its value (a cell with its own formatting keeps only that); every cell the batch
    wrote keeps exactly what was written, inside a range or not. So a spill whose anchor
    is overwritten, shrunk (`=SEQUENCE(2)` over a five-row spill) or moved by a row
    removal leaves no former result behind as a literal, and a value written beside it
    in the same batch stays. A dynamic-array anchor (a cell whose `cm` names a cell
    metadata record that `xl/metadata.xml` marks `fDynamic="1"` under `XLDAPR`; Codex
    review 13; `cm` read as the xsd:unsignedInt it is, so `cm="01"` and `cm=" +1"` are
    record 1) keeps only its own address as its `ref` on such a save, unless it is held: the spill is Excel's to compute on open, and a
    value written inside the old spill is outside every range when the reopened file is
    saved again. A fixed array keeps its extent unless a result was overwritten (Held values
    below). A data table keeps its extent.
    One reader (`dynamicArrayMetadata`,
    `packages/xlsx-gateway/src/glad/dynamic-array-metadata.ts`) reads the metadata
    part for the planner, which puts the first record marked dynamic on a new spill anchor
    (never a fixed array's record before it), and for the removal pass. The part is read
    as it is, never rewritten (a comment or a vendor extension stays), with namespaces
    resolved (`xda:dynamicArrayProperties` only; a vendor element of that name is
    ignored) and numbers and flags as XML Schema spells them (`xsdUnsignedInt` and
    `xsdBoolean` in `@gladoffice/platform/xml-tag`: XML whitespace around, an optional
    `+`, `true`/`false`/`1`/`0`); anything ambiguous or that it would have to skip (two
    XLDAPR types or future blocks, two flags in one block, a flag outside a block, a record
    naming no block, a number or flag XML Schema does not spell so, a cell's `cm` that is
    no number, markup compatibility anywhere, an element such as `mc:AlternateContent`
    or an attribute such as `mc:Ignorable`, `mc:ProcessContent` or `mc:MustUnderstand`,
    SpreadsheetML where the schema puts none or inside another vocabulary's element, a
    root other than SpreadsheetML `metadata`) refuses the value-changing save, naming the
    part (Codex reviews 14 to 16). The XLDAPR type's index is found once per read. A sheet
    the batch duplicated starts with its source sheet's ranges, and the cells the batch
    wrote there keep their values (`BatchCells.added`, from the editor's request and the
    CLI's sheet plan; Codex review 12). A scalar formula written over an anchor keeps no `t` or
    `ref`. A value or formula written over a shared formula's master gives each follower
    its own formula, translated from the master's, so no follower is left pointing at a
    master that is gone.
  - **Cells of a fill or a paste in the grid** share a formula by an id, and one of them holds
    its text. When that one is cleared, another takes the text over; after an undo two hold
    it. A cell that holds the text keeps it whatever happens to the other
    (`apps/sheets/tests/shared-formula-undo.test.ts`; a patch of `@univerjs/engine-formula`).
    A pasted cell never takes the id along, only its own formula, so a paste over the cells it
    was copied from loses none (`formulas pasted over the cells they were copied from stay
formulas, in the file too`, `apps/sheets/tests/paste-formulas-live.test.ts`).
  - **A paste straight after a copy** waits until the copy is on the clipboard, then pastes that
    copy, from the keyboard and from the menus. Before, Ctrl+V took the copy before it
    (`Ctrl+V while a copy is still being written pastes the new copy`).
  - **An older copy pasted again** (from the system's clipboard history, or through Paste Options)
    brings its own conditional formats and data validation, whatever was copied since. Before,
    it took those of the newest copy, and nothing at all was pasted when that one was larger
    (`an older copy pasted after another one brings its own rules`). When a filter has changed
    which of its rows show since, it brings its cells without the rules. Both in
    `apps/sheets/tests/table-paste.test.ts`.
  - **Undo of a paste over a formula** gives back the format the cell had and nothing of the
    pasted one (a patch of `@univerjs/sheets-ui`; `Undo of a paste over a formatted formula takes
away every format the paste brought`, same file).
  - **An edit during a calculation:** the calculation writes its results where the formulas were
    when it began. One for a cell that has no formula any more, as rows moved or a value was
    typed over it, is dropped: it stood on the screen and was not in the file (`a result that
comes after its formula moved or was typed over is written nowhere`, same file).
  - **A long session:** each redraw of the grid and each pause of a calculation closes the message
    channel it made, so nothing is left in memory per edit
    (`apps/sheets/tests/macro-task-channel.test.ts`; a patch of `@univerjs/core`).
  - **XML edits (Codex reviews 8 and 9):** every attribute edit in worksheet and workbook
    XML (a cell's `r` and `t`, `calcPr`, namespace prefixes) goes through one tag reader,
    `@gladoffice/platform/xml-tag`: attributes in either quote style, character references
    decoded (`t="arr&#97;y"` is an array formula; `&#0;` and names XML does not define,
    such as `&constructor;`, are unreadable markup). Since round 12 the parts a save
    touches reach the planner only in canonical spelling (above), and a cell's children
    are written in CT_Cell order (`f`, `v`, `is`, `extLst`). The relationships prefix
    `r:` is bound on the root when a hyperlink is added; a part where `r` is bound to
    another namespace refuses rather than guess.
  - Acceptance (`packages/xlsx-gateway/tests/formula-results.test.ts`) `a changed save
strips every formula's value and type, shared followers included`, `the cells of an
array or data-table range lose their values too`, `values in CDATA and other namespaces are not cells; a comment refuses the save`, `a worksheet written with a SpreadsheetML prefix refuses the save`, `a strict-namespace worksheet loses its formula values the
same way`, `a cell without an r attribute is placed by its position in the row`, `markup
the reader cannot read fails the save, naming the part`, `every save operation kind is
classified, and only formatting and metadata keep values`, `a worksheet whose entry
differs from its relationship only in case loses its values too`, `a target with no entry fails the save`, `many single-cell arrays cost one look per cell`, and from round 12 `arrayRanges reads array and data-table ranges from a whole part or a band`, `shiftedRanges moves, grows and shrinks ranges with the row and column operations`, `the stripper keeps the cells this save wrote and clears the rest of a former range`, `a cell inside a range the batch filled whole counts as written`, `sheetStripOptions plans every worksheet, unnamed ones with empty options`, `a smaller array over a spill keeps a value the batch wrote inside the old range` (and, from Codex review 12, after a reopen and a second save), `removing the anchor row clears the surviving spill cells`, and from Codex review 12 `many former single-cell ranges cost a bounded number of looks each`, `a duplicated sheet keeps a value the batch wrote inside its copied spill`, and from Codex review 13 `shrinks a dynamic array anchor and keeps a fixed array whole`, (`packages/xlsx-gateway/tests/workbook-parts.test.ts`) `a sheet deleted and added again by name keeps what the batch wrote there`, `a sheet copied in the save is shifted by a row insert on another sheet`, `a read takes a commented package relationship as it is`, `takes only the top-level sheet list; a list inside AlternateContent reads but never saves`, `finds macro sheets by their Microsoft relationship types`, `a read resolves the workbook once, however many sheets it has`, (`packages/cli/tests/xlsx-gateway-ops.test.ts`) `a worksheet stored in other letter case keeps its validation when one is added`, (`apps/sheets/tests/streaming-save.test.ts`) `a value edit inside an array formula on a large worksheet refuses; one outside saves`, (`apps/sheets/native/xlsx-engine/src/browser_tests.rs`) `browser_array_ranges_reads_every_array_formula_ref`, and from Codex review 14 (`packages/xlsx-gateway/tests/formula-results.test.ts`) `takes the first record marked dynamic, never a fixed one before it`, `ignores a vendor flag and reads past a comment`, `refuses %s` (ambiguous metadata), (`workbook-parts.test.ts`) `a new spill anchor takes the record marked dynamic, not a fixed one before it`, `refuses to duplicate or edit a macro sheet`, (`packages/cli/tests/xlsx-gateway-ops.test.ts`) `the metadata reader takes entries stored with a leading slash`, (`apps/sheets/tests/streaming-save.test.ts`) `firstCellInside finds the first edited cell inside a range`, (`browser_tests.rs`) `browser_array_ranges_refuses_an_oversized_token`, and from Codex review 15 `reads XML Schema spellings and many records`, `refuses %s` (AlternateContent, a stray block, fDynamic="yes"), (`workbook-parts.test.ts`) `a sheet added while %s is removed takes the smallest free name, %s`, `a chart sheet with a stray worksheet relationship is still no worksheet`, the spill-anchor test with linked metadata and a second save, (`packages/platform/tests/xml-tag.test.ts`) `reads xsd:boolean`, `reads xsd:unsignedInt`, (`xlsx-gateway-ops.test.ts`) `sheet check and the metadata reader skip entries they do not read`, (`apps/sheets/tests/save-error-localization.test.ts`) `names the dialog or macro sheet that refused the save`, and from Codex review 16 `refuses %s` (markup-compatibility attributes, a cell metadata block inside another vocabulary), `reads XML Schema spellings and many records` (with 20,000 types), (`workbook-parts.test.ts`) `a leftover relationships part keeps its name taken; a removal finds it in any case`, (`xlsx-gateway-ops.test.ts`) `sheet check, the metadata reader and a dry run refuse a damaged entry they read`;
    (`packages/xlsx-gateway/tests/workbook-parts.test.ts`) `reads a sheet id by its namespace, never by the spelling r:id`, `takes only the exact officeDocument and worksheet types`, `refuses a sheet with two Office ids, two sheets of one name or one part`, `the cross-sheet pass finds worksheets by relationship, wherever they are stored`, `a workbook the save refuses still reads its sheets`, `finds a chart sheet by name and keeps it out of the worksheets`;
    (`packages/xlsx-gateway/tests/canonical-xml.test.ts`) `returns a canonical part as the same string`, `re-spells quotes, spaces, references, end tags and CDATA`, `refuses %s` (comments, processing instructions, DOCTYPE, prefixed elements, SpreadsheetML at any depth inside AlternateContent, unreadable markup), `keeps an mc:AlternateContent around other vocabularies only`, `keeps the object markup Excel writes inside mc:AlternateContent, and nothing else` (from Codex review 13 with an extension's `control` and a formula inside a control), `refuses a calcPr inside mc:AlternateContent`, `refuses a prefixed workbook and prefixed relationships`, `resolves targets from the part the relationships describe`, `refuses a comment, a duplicate Id, an undecodable target and two workbooks`;
    (`apps/sheets/tests/former-spills-save.test.ts`) `a cell written inside a former spill keeps it; the rest lose theirs`, `a removed anchor row leaves the spill it had without values`, `a value written inside a shrunk spill survives a later save of the reopened file`, `a duplicated sheet keeps a value written inside the spill it copied`;
    (`apps/sheets/tests/streaming-save.test.ts`) `a streamed worksheet with SpreadsheetML on a prefix refuses the save, naming it`;
    (`apps/sheets/tests/formula-results-save.test.ts`) `an edited save leaves every
formula in every sheet without a value`, `a style-only save keeps every stored value
byte for byte`, `an unrelated edit never turns Excel's total into an engine value`,
    `every request field maps to a classified operation`, `a column resize, a row height and a whole-column format keep every value`, `hiding a row, grouping or a filter changes values`, `a worksheet past the entry limit keeps what the planner wrote; the workbook recalculates`, `a workbook opened from another format saves without its
converted values`;
    (`apps/sheets/tests/bridge-engine.test.ts`, through the bridge) `a save and a recovery
capture through the bridge leave a typed formula without a value`, `a converted workbook captured before the editor shows it saves without its values`, `a split save that
changed values in its first phase strips them after its last; a style-only save keeps
them` (an interrupted split save, then a style-only retry, included);
    (`apps/sheets/tests/office-fixtures.test.ts`) `a saved workbook with one value changed
holds no formula value, and a style-only save keeps them all` (every corpus file, no
    allow-list);
    (`packages/xlsx-gateway/tests/xml-attribute-edits.test.ts`) `a recovery save of a cell
with a single-quoted r writes one r`, `overwriting an array anchor removes its former
spill cells`, `overwriting a shared-formula master gives each follower its own formula`,
    (`apps/sheets/tests/array-formula-master-save.test.ts`) `clears the former results of an
edited master, keeping their formatting`,
    `a refreshed cell keeps CT_Cell child order`, `calcPr is created in schema order, after
externalReferences and definedNames`, `a strict-namespace workbook gets fullCalcOnLoad`,
    `a manual calculation mode is kept with fullCalcOnLoad set`, `a processing instruction before the root is
left alone`, `an unprefixed element of another namespace keeps the part unnormalized`,
    `sets the real calcPr, never one in a comment`, `sets a calcPr in a locally bound prefix,
never adding a second one`, `leaves markup it cannot read unchanged, and says the flag is not set`,
    `normalizes a root prefix bound in single quotes`, `leaves a part alone where the prefix
is bound to another namespace inside`, `binds r: once on the root, whatever quotes the
input used`, and from Codex review 10 `keeps a prefix binding that mc:Choice Requires or
mc:Ignorable still names`, `a cell written with whitespace around = keeps one r`, `an anchor written with ref before t clears its former spill`,
    `an anchor with a comment before its formula refuses the save`, `a scalar formula
over a spill anchor drops the extent and keeps the batch values`, `overwriting a
data-table master clears its former range`, `a worksheet the reader cannot read fails the
save with a clear error`, `a calcPr inside mc:AlternateContent refuses the save`, and from round 12 `an end tag with a space is re-spelled and the next cell survives`, `a comment in the workbook relationships refuses the save`, `a cell formula inside mc:AlternateContent refuses the save`, `a worksheet that binds r to another namespace refuses a new hyperlink`, `a worksheet with a comment refuses the save`, `a worksheet with a SpreadsheetML prefix inside refuses the save`, `a processing instruction before the root refuses the save`, `a workbook written with a SpreadsheetML prefix is refused, not marked`, `shifts a canonical sheet's reference to the edited sheet`, `refuses a prefixed formula on another sheet instead of leaving it unshifted`;
    (`apps/sheets/tests/xlsx-prefixed-namespace.test.ts`) `an unedited save of a prefixed workbook refuses before writing anything`, `refuses a part that binds r to another namespace`;
    (`apps/sheets/tests/array-formula-master-save.test.ts`) `writes a plain formula over a
dynamic-array anchor when the formula does not spill`;
    (`packages/cli/tests/xlsx-recalculation.test.ts`) `sheet apply leaves every formula
without a value and sets fullCalcOnLoad`, `a style-only apply keeps every stored value`,
    `a manual-calculation workbook gets the manual_calculation note`, `a column width or a row height keeps every stored value`, `hiding a row leaves every formula without a stored value`, `an apply to a workbook with SpreadsheetML on a prefix refuses, naming the part`, `a mis-cased worksheet entry never keeps a stale
value on apply` (the CLI's writer finds parts by their exact names and refuses such a
    file unchanged), `an ODS converted to xlsx has the engine's value, not its own`, `a gladsheet with a
stale cache sidecar converts with the engine's values`; (`packages/cli/tests/xlsx-write-once.test.ts`)
    `an apply writes the destination once`, `sheet apply with a cell and document properties writes the destination once`, `create --header writes the destination once`; a style-only `sheet apply book.gladsheet --out book.xlsx` is checked in `a gladsheet with a stale cache sidecar converts with the engine's values`; (`apps/sheets/tests/bridge-engine.test.ts`) a Save As with nothing edited, in `a workbook opened from another format saves without its converted values`;
    (`packages/platform/tests/xml-tag.test.ts`) the tag reader's own tests.
  - **Excel still recalculates:** every edited save already sets
    `<calcPr fullCalcOnLoad="1">` and drops the calculation chain: the part the
    workbook's calcChain relationship names (relative or package-absolute, any path,
    any letter case, its attributes in either quote), with its content type and
    relationship. Only a live relationship of the OOXML calcChain type (transitional or
    strict) names the chain: never a file name, a commented-out element, a processing
    instruction or another type ending in `calcChain`; a part another workbook
    relationship names (a worksheet stored as `xl/CalcChain.xml`) is never taken for it,
    and an external link with the same target text survives. A workbook without a chain
    relationship, and a save that only renames sheets, never reads `[Content_Types].xml`.
    The package's own XML (relationships, content-type overrides, the workbook's sheet
    list) is read as XML by one reader, `@gladoffice/ooxml-repair/opc` on the repair's
    tokenizer: comments, processing instructions and CDATA name nothing, attributes read
    in either quote with their escapes decoded, elements may close with an end tag and
    carry any prefix, and an element is removed as the span it covers, never by a
    pattern that could match a commented copy. Elements are matched by namespace and
    path from the root (a sheet is `workbook/sheets/sheet` in the SpreadsheetML
    namespace, transitional or strict; a relationship `Relationships/Relationship`, an
    override `Types/Override` in the package namespaces; a part that declares no
    namespace reads as if it did), so a sheet list in workbook extension data names no
    sheet. Every write to `xl/workbook.xml`'s sheet list, a relationships part or
    `[Content_Types].xml` goes through those spans: an element is added inside its parent
    with the parent's prefix, removed by its span, and a relationships part is empty only
    when the reader finds no relationship in it. The same holds for every other
    `xl/workbook.xml` writer: defined names (the Name Manager, print areas and titles,
    sheet-scoped names renumbered or cloned by a sheet plan, references renamed or
    shifted), workbook protection, the active tab, `calcPr` and pivot caches are found by
    path (`workbook/definedNames/definedName`, …) and written by span; a new workbook
    child goes right after the child it follows in CT_Workbook's order (just before the
    next one when another element, such as `mc:AlternateContent`, stands between them),
    else at the end, with the workbook's prefix, so a prefixed workbook with a comment (which the
    read-time prefix pass leaves as it is) never silently loses one of those writes. A
    guard test refuses a literal workbook, relationships or content-types tag (such as
    `</sheets>` or `</Relationships>`) anywhere in the gateway's code, a new-package
    template (CSV import) aside. A sheet-scoped name is saved with the position of its
    sheet in the final tab order, whatever tabs were added, deleted or moved; a deleted
    sheet's names go with it. The editor holds one definition of a name, so when two tabs
    scope the same name to themselves (as Excel does when a sheet is duplicated) the
    second stays in the file: it is known by name and scope, and follows row, column and
    tab changes there. Every `workbookView` keeps its active tab and the first tab
    in its bar. Pivot cache definitions, like worksheets and charts, are
    the parts their Office relationship names, never a folder pattern. Each relationships
    part has one id allocator per save: an id handed out early (a new sheet's, written to
    the workbook before its relationship) is reserved, so a later relationship in the same
    save (dynamic-array metadata, styles) never takes it, and the repair pass never
    renumbers a duplicate id that its source part references. A target resolves once by
    the OPC rule (relative to the source part's folder, a leading `/` from the package
    root, never with `xl/` stripped) to a stored entry, and every lookup and deletion uses
    that entry: dropping the chain or deleting a sheet removes exactly the entries resolved,
    a content-type override is matched to the entry its part name resolves to (`%24` and
    `%2524` name different parts), and a relationships part in other capitals (`.RELS`)
    has its owner found as any other. Attributes are read through the parsed element and
    namespace URIs: a sheet's relationship id is the attribute in the Office relationships
    namespace (never a vendor's `v:id`), namespace declarations are compared after their
    character references are decoded, an attribute is rewritten as a whole attribute
    (never as text inside another one's value), a defined name's formula is read as text
    (CDATA included) and written escaped, and a namespace declaration is added on the
    root's own start tag, never on markup inside a comment before it. A container is
    removed as empty only when it holds no element at all (names inside
    `mc:AlternateContent` count). The pivot source guard reads the cache by namespace and
    path, and covers every local source form: `worksheetSource@sheet`, a
    `worksheetSource@name` naming a table (its sheet is the table's) and each consolidation
    `rangeSet@sheet`. A rename rewrites the sheet forms, and deleting a sheet any of them
    reads from is refused, as is a row or column change inside a table a pivot reads by
    name. A source with an `r:id` lives in another workbook: local renames and deletions
    never touch or block it. A save that renames sheets runs in two phases. Phase 1
    applies only the renames to the file as it was opened, through temporary names that
    are never legal sheet names (every old name to its own temporary name, then every
    temporary name to its final name), so chains and swaps come out exact; a part that
    would still hold a temporary name fails the save. It rewrites every existing reference
    once, in one table of formula locations: worksheet formulas, every element named `f`
    in any prefix (`xm:f` of x14 validation, formatting and sparklines, chart series in
    the chart namespace whatever its prefix), `formula`, `formula1` and `formula2`,
    `cfvo@val`, a table's `calculatedColumnFormula` and `totalsRowFormula` (read with the
    package's XML reader: named and numeric character references and CDATA decoded,
    attributes in either quote, written back escaped), defined names with print areas, the location of a hyperlink without an `r:id` (one with an
    `r:id` opens another file and keeps its location), pivot sources and the sheet list.
    Sheet names are unique without regard to letter case, as in Excel: a rename or a new
    tab that would repeat a name in other capitals is refused. Phase 2 applies every other change to that result, and
    every payload names sheets by their final names: no rename pass runs in phase 2, so a
    formula, link, print area or row change written in this save is never rewritten
    again. The callers therefore hand over final names: a formula follows the renames
    made after it was entered, as in Excel. The browser grid rewrites resident formulas
    on a rename and the edit journal rewrites the formulas it holds (cells evicted from
    the loaded window included) with its pending link targets and sparkline sources; the
    CLI batch rewrites, at each rename in batch order, its formulas, chart series and the
    rule and threshold formulas and validation formulas it carries for the save. A CLI
    link into the workbook is bound to its tab by identity when the op is read: it follows
    renames and the row and column ops after it on that tab, and is refused when the batch
    deletes its tab or cell. A link to a tab the batch has not made yet binds when a tab
    of that name first appears. Its destination is read as formulas read an address (a
    cell, range, whole columns or rows) and moves or is refused as a formula's would; a
    name never moves. Duplicating a tab the batch adds is refused (the writer copies
    from the file). A CLI batch never gives a deleted tab's identity to a new one, so a tab deleted
    and recreated under its name is always a removal and an addition. Renames and row and
    column shifts read formulas with one sheet-reference reader (`sheet-references.ts`
    in the gateway): it steps over string literals, structured references and references
    into another workbook (`[1]Data!A1`, `'[Book.xlsx]Data'!A1`), matches sheet names
    without regard to case, reads lowercase cell addresses, renames either end of a 3-D
    span (`Jan:Mar!B8`, which never shifts) and the sheet of a sheet-scoped name
    (`Data!TaxRate`), and reads the second qualified end of a range as a reference of its
    own (`Data!A1:Data!A10`, `INDEX(…):Data!A10`); an address followed by a name character
    or a period is a name (`q1.sales`); an address never reaches past Excel's last column,
    XFD, or into text before a `!` (`YTD2025!A10` is a qualified end). The CLI's own row
    and column shifts read formulas with the same reader and shrink a range whose two ends
    both name the sheet as one range. A hyperlink location is read as a location: its
    sheet is everything before the last `!`, quoted or not (`Sales Data!A2`). Row and
    column shifts run over the same table of formula locations with the same XML read and
    escaped write, on the edited sheet too (CDATA stays text, thresholds move); its
    tables' formulas move unqualified, other parts' only where they name it; anchors
    (`ref`, `sqref`) are read in either quote. A carriage return written into
    formula text is `_x000D_` (Escapes in formula text); one in an attribute, a tab and a line
    feed stay character references. A formula location
    whose attributes cannot be read fails the save. On the edited sheet, anchored items in
    deleted rows or columns are removed before destinations move, and a link whose
    destination is deleted keeps its text (a row move that would split it is still refused).
    A range written as two qualified ends
    (spaces around the `:` allowed) moves as one range. One grid-edge rule serves the save writer and the
    CLI (`clampToGrid`): a range's far end pushed past the last row or column stops there,
    as Excel keeps `$B$2:$B$1048576` as `$B$3:$B$1048576` when a row goes in above it;
    only a single cell or a range's near end pushed off the grid becomes `#REF!`.
    A reference whose cells are all deleted becomes `#REF!` too, as Excel writes it (after its
    sheet's name when it has one: `Data!#REF!`), in cells, rules, validation, names, print
    areas and titles, charts and sparklines alike: deleting is never refused for a formula, in
    the app, the CLI and MCP (decision 2026-12-24), and Undo brings the old reference back. The
    grid's edge holds for column formats and rows too: what is pushed past XFD or row 1,048,576
    goes when it is only a format, and the save is refused when it is a value or a formula, as
    Excel refuses the insert. A rule's formulas are written for the first cell of its first
    range: when that cell is deleted or another takes its place, they are written for the new
    first cell before they move (`A2>5` on `A2:A9` stays `A2>5` when row 2 goes). A range written high to low is read low to high. Anchors are read
    with the attribute reader (a `>` inside a quoted value never ends a tag), range lists
    split on any whitespace, and `xm:sqref` (sparklines, x14 rules) moves like `sqref`
    under the same grid-edge rule; a sparkline or x14 rule whose cells are all deleted goes
    with them before the others move; its list keeps a count equal to its children (an
    emptied list goes, an emptied sparkline list with its group). A range written high to low is ordered only to decide
    what a shift does: one the shift leaves in place keeps its text. The validation writer
    reads existing anchors with the attribute reader and never drops a rule it cannot read.
    A CLI link bound when its tab appears moves only with the shifts after that. A part too large to rewrite is scanned for the name in
    any letter case, in text, CDATA and attribute values; when it may name the sheet the save is refused. Repair indexes the relationship ids its source references once per
    part. A package-root part's relationships part is `_rels/<name>.rels`, and its targets
    resolve from the package root. A PivotTable and its cache are found by their relationships
    wherever they are stored, at the package root too: Refresh saves them, and the table or sheet they read is guarded (`apps/sheets/tests/root-pivot.test.ts`,
    `finds the pivot of a cache by its relationship, both at the package root`,
    `a PivotTable stored at the package root guards the sheet it reads`). A new sheet's `r:id` is written with the prefix bound
    to the Office relationships namespace on the workbook root, and one is declared when
    none is. A duplicated sheet's relationships are those of its own part's `_rels` part,
    wherever the part is stored. The copy gets its own charts, tables (under new names),
    notes and threads, and shares pictures with its source; its printer settings are left
    out. Its charts (the full ranges of a filtered one too), sparklines and linked text boxes
    read the copy's cells, and a print area given as a table (`Prix[#All]`) names the copy's; a cell's formula keeps the sheet it names. A sheet with a PivotTable,
    slicer, form control, embedded object or a table loaded from a query is not duplicated: the
    editor refuses the copy with the reason the save would give (`sheetCopyProblem`,
    `src/glad/sheet-copy.ts` in the gateway). A copy shows its charts, pictures and shapes once
    saved and reopened, as the file has them, and the editor says so
    (`packages/xlsx-gateway/tests/sheet-copy.test.ts`). Validation rules in Excel's
    extended (x14) form are shown and edited like the plain ones, and a rule that names another
    sheet is written in that form
    (`an extended validation rule is read, edited and read again`). A list whose source is a
    table's column, or a name for one, shows the column's cells and is written back in the
    file's words, so it goes on growing with the table; a list changed to other cells, or whose
    name is gone, is written as its cells
    (`a list that names a table column is written back by its name`).
    Order of a sheet's elements: Excel repairs a sheet part whose elements stand in another
    order than the schema's, so one function (`placeSheetChild`, `src/glad/sheet-children.ts`)
    puts every new one in its place among the sheet's own, by the order table of
    `ooxml-repair`, and one (`sheetChild`) asks for one of them
    (`a saved view's filter is not the sheet's: a table may stand there`,
    `a new filter goes after the scenarios and before what sorts by it`). An element of the same name inside
    a data bar's rule or a saved custom view is never taken for the sheet's, and page setup and
    filter edits leave the views as they are
    (`goes to its place, a data bar and a saved view stay as they are`). Every sheet the
    gateway's and the editor's tests save is checked for that order
    (`packages/xlsx-gateway/tests/sheet-order.ts`).
    One part-name lookup serves every caller (worksheet and chart
    lookups, the parts a deleted sheet takes with it and those another part keeps): a
    target resolves to the stored entry of that name, an exact spelling before one in
    another letter case, its percent escapes decoded, else as written. The workbook's
    relationships are parsed once per save; a sheet deletion removes the overrides of
    every part it takes with it in one pass over the content types, and a note edit
    that adds or removes no part never reads them. Worksheets and charts are the parts relationships of those
    Office types name, under any name, extension and letter case, never a file name: a
    row or column change shifts references in a sheet stored as `xl/WorkSheets/…`,
    `xl/charts/…` or `xl/custom/data.part`, a vendor part in a worksheets folder is left
    alone, and deleting a sheet such a worksheet references leaves `#REF!` there. A save never
    adds a part whose name differs from an existing part's only in letter case (it is
    refused), and a new sheet's part name skips names taken in any case. A sheet rename
    rewrites the name attribute in either quote; single-quoted sheet ids count when a
    new sheet takes the next one. Excel
    rebuilds the chain and recalculates every formula on open, so a cached value the
    engine could not refresh is never what Excel shows. An
    unedited save keeps each part byte-identical, including its namespace declarations,
    byte-order mark and existing recalculation settings; an edited save of a workbook
    with a byte-order mark and no namespace prefix still sets `fullCalcOnLoad` and
    writes well-formed XML.
  - **A workbook part in UTF-16:** the packaging rules allow it and Excel opens it (PhpSpreadsheet's
    own reader tests hold two such files), but the engine and the gateway read UTF-8. So
    `xl/workbook.xml` is written as UTF-8 before anything reads the workbook (`utf8Part`,
    `packages/xlsx-gateway/src/glad/utf8-part.ts`): in the app by the `partCase` task below, in the
    CLI and MCP where a password would be taken off (`withOfficePassword`). The file on disk
    changes only when it is saved. Other parts in UTF-16 have not been seen. Acceptance: `a part in
UTF-16 becomes UTF-8 and says so` (`packages/xlsx-gateway/tests/utf8-part.test.ts`), `a workbook part in UTF-16 is
written as UTF-8 before the open, under its standard name` (`apps/sheets/tests/part-case.test.ts`),
    `a workbook whose workbook part is UTF-16 is read, edited in place and read again` and
    `an encrypted one is read with its password` (`packages/cli/tests/xlsx-utf16.test.ts`).
  - **PivotCharts (2026-12-31):** as in Excel, a chart inserted with a cell of a PivotTable selected
    (Insert Chart, Recommended Charts, PivotChart) plots the whole PivotTable without its grand
    totals and is its PivotChart; a scatter chart, which Excel does not make from one, plots the
    selected cells. In the saved file the chart part names its PivotTable (`c:pivotSource`
    `[]Sheet!Name`, and `c:pivotFmts` in the order of the schema). The save decides at its end, when
    every PivotTable, of the file or new, is where it stays (`settlePivotCharts`,
    `packages/xlsx-gateway/src/glad/pivot-charts.ts`), for the charts it adds: one that carries the
    name of its PivotTable (`pivotTable`, which a choice of other series takes away) is bound when the
    file gets that PivotTable, and one without it when its value ranges cover all values of a
    PivotTable, with or without its grand totals and its header rows, and nothing else (the
    assistant's chart of one with a column field gets the series of Insert PivotChart, as the names
    stand in the second header row). That second rule serves the
    CLI and MCP, and the assistant's chart by the same function (`plotsPivot`, `glad/pivot-plot.ts`)
    when it is made, so that it is built again with its PivotTable before a save too; a chart of a part of a PivotTable stays an ordinary chart with
    the cells that were asked for. A PivotTable that is not in the file leaves an ordinary chart. A new
    PivotTable that is saved after a structural change takes the new charts and pictures into its own
    second phase. A PivotChart of the file keeps its part byte for byte through an unrelated edit, and
    renaming its PivotTable's sheet renames it in `c:pivotSource`. A sheet with a PivotTable cannot be
    deleted, so none of them loses its source. A PivotTable that is built again (a refresh, a slicer or
    timeline, Edit PivotTable) builds its charts again in the same undo step, as Insert PivotChart
    would (`pivot-chart-replot.ts`): those made from it in this session, and those of the file that
    name it in `c:pivotSource`, on any sheet. When it still has as many series they keep their look;
    otherwise a series keeps the colour of the one that had its name. The one series of a chart of
    one value is called after the value, and so is the chart's title when it was the same; a series
    that takes its name from a cell keeps it, as Excel's do ("Total" in Excel's language). A chart of the file whose
    series cannot be replaced (Select Data refuses it too) keeps its cells then. The screen draws a PivotChart as an ordinary chart,
    whose values follow the cells it names. Acceptance (`apps/sheets/tests/pivot-chart-save.test.ts`):
    `a chart inserted from a cell of a new PivotTable is saved as its PivotChart`, `a chart from a
PivotTable of the file is bound too, and an unrelated edit keeps the binding`, `a PivotChart over
subtotals, which has no cell references, is bound by name`, `part of a PivotTable, and a scatter
chart, stay ordinary charts`, `a PivotTable moved or refreshed after the chart was made is still its
source`, `a chart whose PivotTable is not in the saved file is an ordinary chart`, `a series pointed at other cells is no longer the PivotTable’s, new values of the same cells are`, `renaming a sheet leaves the PivotCharts of a sheet whose name begins with its name and a "!"`;
    (`apps/sheets/tests/pivot-chart-replot.test.ts`) `a new category of a refresh is in the chart, and
Undo takes it out`, `a slicer leaves the grand total out, and a series that goes leaves the others
their colour`, `a PivotChart of the file is built again too, one with other cells is not`,
    `the assistant’s chart of a whole PivotTable is built again with it, one of a part is not`,
    `Edit PivotTable gives the chart the new rows`, `another value of as many cells names the series and the chart anew`,
    `a series named by a cell stays Total (and Ergebnis), and so does the title`,
    `a new set of series drops the settings of the old ones by number, Select Data does not`; CLI
    (`packages/cli/tests/xlsx-pivot-chart.test.ts`): `a chart of a whole PivotTable is its PivotChart,
and follows its sheet’s name`.
  - **Part names in any letter case:** package part names are case-insensitive (Open
    Packaging Conventions), and Excel opens a workbook whose ZIP entries are spelled
    `xl/WorkBook.xml` or `xl/worksheets/Sheet1.xml` while its relationships say
    `workbook.xml` and `worksheets/sheet1.xml`. Before such a workbook opens, Sheets'
    engine worker, and the CLI and MCP where a password would be taken off
    (`withOfficePassword`) and in `inspect` and `clean`, rename entries in the ZIP headers only (same length, nothing
    recompressed), so the reader and the save planner see the same names: the parts
    they open by a fixed name (`[Content_Types].xml`, `_rels/.rels`, `xl/workbook.xml`,
    its relationships, `xl/styles.xml`, `xl/sharedStrings.xml`, `xl/theme/theme1.xml`;
    `packages/xlsx-gateway/src/glad/fixed-parts.ts`) take that name when Office's relationship of their own type (styles
    for `xl/styles.xml`, …; never another producer's type ending the same way) or none
    names them; every other entry, a worksheet stored as `xl/Styles.xml` included, takes
    the spelling its relationship gives it, resolved from the name its source part
    keeps, else its `[Content_Types].xml` override. An entry keeps the first name that
    finds it: an override never renames a part a relationship already found, and a
    relationship inside a comment or processing instruction names nothing. The check
    reads a well-spelled workbook's relationship parts once: only a package without the
    exact content-types name, with an entry differing from a fixed name only in case
    (`xl/sharedstrings.xml`), or with a relationship target (in any relationship part)
    that names an entry only in another letter case, `calcChain.xml` for
    `xl/calcchain.xml` included, or a relationship part spelled otherwise than its part
    (`xl/worksheets/_rels/Sheet1.xml.rels` for `xl/worksheets/sheet1.xml`), loads the exact
    pass; no file-name spelling decides it. A relationship part over 4 MiB is never read
    by the check or the pass (Office's own are far smaller; the open validates it as a
    stream), so it cannot stop an open the engine accepts.
    Case variants of one name are grouped in one pass. The Office compatibility
    repair compares part names without letter case too (and finds the text of a
    mis-cased source part, a target stored with its percent escapes as written, keyed
    under that stored spelling for its override, and a target written with XML escapes
    such as `R&amp;D.png`), and a source that names the id in either quote keeps its
    relationship, so it never drops a live relationship or an override whose part
    differs only in case. It decodes both sides of a reference with one decoder
    (`Id="rId&#49;"` is `rId1` wherever it is written), XML-escapes every name it writes
    back, and gives an override only for Office's own relationship types, never another
    producer's type that ends the same way.
    The open session, its saves and an
    unedited export carry the corrected names; nothing is refused. Where
    (`part-case.ts` and `partCaseFixed` in `part-case-check.ts`, both in
    `packages/xlsx-gateway/src/glad/`; the CLI's `readableWorkbook` in `xlsx-package.ts`; task
    `partCase` in `apps/sheets/src/web/part-case-task.ts`, served by `engine-tasks.ts` and by the CLI's office page, called
    by `bridge.ts` before the open; the corpus runner uses the
    same function through the engine, whose size limits apply).
  - Acceptance: the bridge test
    `a workbook with mis-cased part names opens, saves an edit and reopens`, the unit
    tests `a mis-cased worksheet part alone is renamed to its relationship's spelling`,
    `an override never renames a part a relationship already found by its exact name`,
    `the parts the readers name directly keep their standard spelling`,
    `a mis-cased standard part is renamed to its standard spelling`,
    `targets resolve from the stored name of the part that holds the relationship`,
    `many case variants of one name are grouped in linear time and none is renamed`,
    `a well-spelled workbook reads only its relationship parts`,
    `lowercase entries a relationship names with capitals are renamed`,
    `a worksheet stored under a fixed part name keeps the name its relationship gives it`,
    `a lowercase standard part is renamed to the standard spelling its readers open`,
    `an entry its relationship names with standard capitals is renamed to them`,
    `an entry a deeper relationship names with other capitals is renamed`,
    `a vendor relationship type never claims a fixed part name`,
    `a relationship in a processing instruction or a comment names no part`,
    `keeps a relationship and an override whose part differs only in letter case`,
    `keeps a mis-cased part's referenced relationship and a literally escaped target`,
    `a target spelled with an XML escape names the part stored with that character`,
    `a reference in single quotes keeps its relationship`,
    `a part stored with a literal percent escape gets the override its relationship needs`,
    `an override for a part stored with an ampersand stays well-formed`,
    `a vendor relationship type never gets an Office content type` and
    `an id written with a character reference keeps its relationship`
    (ooxml-repair), `a relationship part spelled in other capitals than its part loads the exact pass`,
    `an oversized relationship part never stops the open` (part-case),
    `reads as the well-spelled one, and the read leaves the file as it was` and
    `an edit reaches the note, the table and the chart it has`,
    `opens with its workbook part in other capitals too` and `clean finds and removes its note`
    (`packages/cli/tests/xlsx-part-case.test.ts`) and `the corpus file with mis-cased parts opens, saves an edit and
reopens` (run when `fixtures-local` holds `Issue301_IgnoreCase.xlsx`); the gateway
    tests (`apps/sheets/tests/xlsx-package-parts.test.ts`)
    `a processing instruction names no relationship`,
    `a chain relationship and override written with end tags go with the chain`,
    `the live chain relationship and override go, not commented copies before them`,
    `a rename alone never reads the content types`,
    `a worksheet stored under any name and extension is shifted`,
    `a part in the worksheets folder no relationship names is left alone`,
    `deleting a sheet a worksheet its relationship names in another letter case references leaves #REF! there`,
    `a save parses the workbook relationships once`,
    `deleting a sheet parses the content types once`,
    `deleting a sheet from a prefixed workbook with a comment removes its sheet element`,
    `replacing a picture keeps a drawing hyperlink to a cell in the workbook`,
    `deleting the last chart keeps a prefixed relationships part that still holds a hyperlink`,
    `a duplicated sheet takes the renames made in the same save`,
    `a sheet list inside workbook extension data never redirects an edit`,
    `deleting a sheet keeps a picture another sheet names in other capitals`,
    `an exact part name wins over a case variant stored after it`,
    `a chart stored with a literal percent escape follows a sheet rename`,
    `editing a note's text never reads the content types`,
    `no gateway writer anchors on a literal workbook, relationships or content-types tag`,
    `defined names are saved into a prefixed workbook with a comment`,
    `a print area is saved into a prefixed workbook with a comment`,
    `workbook protection is set and cleared in a prefixed workbook with a comment`,
    `a pivot cache entry is added to a prefixed workbook with a comment`,
    `an edited save sets fullCalcOnLoad in a prefixed workbook with a comment`,
    `a sheet rename and removal re-point names and the active tab in a prefixed workbook with a comment`,
    `a row deletion shifts defined names in a prefixed workbook with a comment`,
    `a hyperlink is added to a prefixed relationships part with a comment`,
    `a pivot cache stored under another name still guards its source sheet`,
    `a new sheet and the workbook's first dynamic-array formula keep their own relationships`,
    `deleting a sheet never removes the part another sheet resolves to`,
    `dropping the calculation chain keeps a part stored under the same name in other capitals`,
    `deleting a part keeps the override of a part whose name differs only by a percent escape`,
    `deleting a sheet keeps a picture a relationship part in other capitals names`,
    `deleting a sheet keeps a picture named under a namespace spelled with a character reference`,
    `duplicating a sheet stored at a custom path reads its own relationships part`,
    `a sheet's relationship id is the attribute in the Office relationships namespace`,
    `a new sheet's relationships prefix is declared on the workbook root, never in a comment`,
    `a prefixed pivot cache with a comment still guards and follows its source sheet`,
    `renumbering a sheet-scoped name changes its scope, never text inside another attribute`,
    `a sheet rename rewrites a defined name stored as CDATA as text`,
    `a tab reorder keeps defined names held in alternate content`,
    `a formula typed on a new sheet named like the renamed one keeps its text`,
    `a formula entered before a rename follows the renamed sheet` (CLI),
    `a renamed tab and a new tab given its old name keep their own edits` (Sheets),
    `a hidden change on a new tab named like a renamed one hides the new tab`,
    `a chain of renames rewrites each reference once` (CLI and gateway),
    `swapped tab names rewrite each reference to its own tab`,
    `a formula evicted from the grid follows a later rename` (Sheets journal),
    `sheet-scoped names after the tabs changed are saved with the position of their sheet in the final tab order`,
    `sheet-scoped names after the tabs changed go with their deleted sheet, and may be scoped to an added one`,
    `a name two tabs both scope to themselves saves the tab the editor holds and keeps the other tab, as the file has it`,
    `a name two tabs both scope to themselves keeps the other tab at its position in the final tab order`,
    `every view keeps its active tab and its first tab in the bar` (`scoped-names-save.test.ts`),
    `a row inserted on a new tab named like a renamed one shifts only its own references`,
    `the rename parser reads lowercase addresses and leaves other workbooks alone`,
    `a print area set before a rename stays on its tab`,
    `a hyperlink written in the save keeps the target it was given`,
    `renames either end of a 3-D span and the sheet of a sheet-scoped name`,
    `leaves string literals, structured references and other workbooks alone`,
    `names with a double quote or an apostrophe never leave a temporary name behind`,
    `a row inserted after a rename shifts the local reference and not the other workbook`,
    `validation, formatting thresholds and sparklines in either schema follow a rename`,
    `a hyperlink into another file keeps its location`,
    `a chart in the default namespace follows a rename`,
    `a table's calculated column follows a rename`,
    `two tabs whose names differ only in letter case are refused` (gateway and CLI),
    `a last tab deleted and recreated under its name starts empty` (CLI),
    `links, rules, validation and charts made before a rename read the renamed tab` (CLI),
    `a pending link target and sparkline source follow a later rename` (Sheets journal),
    `scans_text_and_attributes_in_any_letter_case` (xlsx-engine),
    `character references in a formula are read and written back as text`,
    `a sheet name spelled with a character reference follows a rename`,
    `a CDATA sparkline source and single-quoted attributes follow a rename`,
    `a rename rewrites the second qualified end of a range`,
    `a hyperlink location names the whole tab before its last !`,
    `a row insert leaves a sheet-scoped name with a period alone`,
    `a sheet's own hyperlink location moves with its rows after a rename`,
    `a table's calculated column on another tab moves with the rows it reads`,
    `duplicating a tab recreated in the batch is refused` (CLI),
    `a row insert leaves a reference into another workbook alone` (CLI),
    `a pending link follows its tab through a rename and a row insert` (CLI),
    `a CDATA formula and a threshold on the edited sheet move with its rows`,
    `a table's calculated column on its own sheet moves with that sheet's rows`,
    `a single-quoted hyperlink anchor moves with its row`,
    `a second qualified end is never read as part of the first address`,
    `a carriage return in a formula string stays one, escaped as Excel writes it`,
    `a hyperlink whose attributes cannot be read fails the rename`,
    `a range whose two ends name the sheet shrinks as one range` (CLI),
    `a link to a tab made later in the batch binds to that tab` (CLI),
    `a link to whole columns follows a delete like a formula; a name never moves` (CLI),
    `deleting a row that holds a link and its destination removes the link`,
    `a reference whose cells are deleted becomes #REF! in every formula of the package`,
    `a rule whose first row is deleted is written for the first cell that stays`,
    `a rule stays with its cells when its first row moves inside it`,
    `an x14 rule whose first row is deleted is written for the first cell that stays`,
    `a column format to the last column stays inside the grid, a merged row stays whole`,
    `an insert that pushes a value off the grid is refused, a format goes`,
    `a range whose second end is a name keeps its first end`,
    `a range written as two qualified ends shrinks as one range when its first row goes`,
    `a range ending at the last row stays inside the grid`,
    `keeps a range ending at the last row or column clamped there, as Excel does` (CLI),
    `turns a cell or near end pushed past the last row or column into #REF!` (CLI),
    `an x14 range ending at the last row stays inside the grid`,
    `a deleted row takes its sparklines with it before the others move`,
    `a range written high to low survives a deletion elsewhere as written`,
    `a link destination follows a row moved out of it as a formula does`,
    `appending a validation keeps a rule whose anchor is single-quoted`,
    `an x14 rule list keeps its count equal to its rules when one goes with a row`,
    `a sparkline moves with its row`,
    `anchors are read quote by quote and their range lists split on any whitespace`,
    `a defined name written by a rename keeps a carriage return as a reference`,
    `a row insert on a sheet of thousands of formulas stays fast`,
    `a range with spaces around its colon shrinks as one range` (CLI),
    `a link bound when its tab appears moves only with the shifts after that` (CLI),
    `a link to a range written high to low keeps only the cells it covered` (CLI),
    `a column change inside a table a pivot reads is refused`,
    `a note on a package-root worksheet links its parts from the package root`,
    `a table stored in other capitals still guards its pivot`,
    `deleting the sheet of a table a pivot reads from is refused`,
    `a rename rewrites consolidation range sets and deleting their sheet is refused`,
    `a pivot reading from another workbook ignores a local tab of the same name`,
    `a package-root worksheet's relationships part is _rels/<name>.rels`,
    `a new sheet's relationship id uses the prefix bound to the Office namespace`,
    `repair reads each referenced relationship id once` (ooxml-repair),
    `keeps media another drawing names in other capitals` (drawing edits),
    `an added override takes the content-types namespace under the Types element's own prefix`,
    `a duplicate relationship id the source references is never renumbered` (ooxml-repair),
    `a save never adds a part whose name differs from an existing one only in letter case`,
    `a new sheet is never given the name of a part spelled with other capitals`,
    `a sheet added next to single-quoted sheet ids gets an id of its own`,
    `the basic reader reads single-quoted sheet names`,
    `an edit saves when the prefixed workbook relationships declare their prefix in single quotes`,
    `a cell edit keeps a worksheet stored under the calculation chain name`,
    `a cell edit drops a calculation chain stored at another path`,
    `a cell edit drops a calculation chain whose relationship uses single quotes`,
    `a row deletion shifts references in a worksheet stored under a mis-cased folder`,
    `an edit only on a worksheet in a mis-cased folder still drops the calculation chain`,
    `only the calcChain relationship type names the chain, and never a commented one`,
    `a part named xl/calcChain.xml that is not the chain survives`,
    `an edit saves when every workbook relationship and the chain override use single quotes`,
    `an edit without a calculation chain never reads the content types`,
    `a single-quoted sheet name is renamed along with the formulas that name it`,
    `deleting a sheet a worksheet in a mis-cased folder references leaves #REF! there`,
    `a worksheet stored under xl/charts/ is shifted as a worksheet`,
    `a cell edit drops the calculation chain with an absolute relationship target`,
    `a cell edit drops a mis-cased calculation chain` and
    `an edited save of a byte-order-marked workbook sets fullCalcOnLoad`.
- **Undo of deleted rows and columns (2026-12-24):** the save replays the session's row and
  column operations on the original file, so an Undo recorded as an insert would write
  blank lines and lose what the file had there. Undo always reverses the newest row or
  column operation, and whatever was recorded after it has been undone too: the list of
  operations is cut back to just before it (`edit-journal-structure.ts`), after a check
  that the Undo is its exact inverse; if not, the Undo is recorded as an operation. An AI batch
  too large for the history is not undone with it: its merges and sizes stay in the list, where the
  Undo moves them. So the
  save writes the file as if nothing had been deleted, with its charts, pictures, links,
  row heights and tables. What the session had changed on those lines before the delete
  (cells, fills, links, page breaks), the places of pictures, allow-edit ranges and the
  filter, and the references of charts are again as they were; the
  other cells an undo step writes, as after an AI batch, are recorded like any edit. Rows
  or columns inserted by hand where some were deleted are blank ones. Acceptance:
  `random edits with a height, undone and redone: the save writes what the grid shows`, the
  same `with a merge` (seeded, `undo-random.test.ts`); in `undo-delete-save.test.ts`
  `a delete that was undone leaves every part of the saved file as it was` (rows and
  columns, seven real workbooks, also with a save in between), `what was edited on the
deleted lines before the delete is back after Undo, and nothing else`, `a file's chart and picture stand where they stood
after the Undo`, `Undo of a delete keeps the merges and sizes of a later batch that the history had
no room for`, `merged cells and a size set after the delete do not keep the Undo from
giving the lines back`, `Redo deletes the lines again, and Undo brings them back once
more`, `rows inserted by hand where rows were deleted stay blank rows`, `one Undo of a batch
that wrote cells and then deleted rows takes the cells back too`, `a picture added this
session stands where it stood, whatever was inserted and undone meanwhile`, `rules and notes
that a delete and its Undo move count as changed only when they were`, `allow-edit ranges cut or
deleted with their rows are whole again after Undo`; in
  the whole app
  `a deleted row brought back by Undo saves the charts and the sheet as they were`
  (`e2e/web/sheets-undo-delete.spec.ts`).
- **Deleted content (2026-12-24):** what a person deleted does not stay in the saved file. The
  last step of every changed save, from the editor, the CLI, MCP and the assistant alike
  (`dropDeleted`, `src/glad/drop-deleted.ts` in the gateway), compares the file as opened with
  the file as planned and takes out what this save made unreachable; it never asks which
  operation ran. A sheet copied in the same save is compared with the copy as it was made, before
  any edit of it:
  - a relationship whose id an attribute of its part named before and names no more (a picture
    in a shape's fill, the address of a link on a deleted row). One that no element ever named
    (comments, tables) counts as used. A header or footer without a picture loses
    `legacyDrawingHF` with its drawing;
  - a part no relationship leads to any more, with its relationships and content type: pictures,
    a note box's picture, a deleted sheet's printer settings;
  - shared strings no cell names any more: the item becomes empty, so no index moves and no
    other sheet is rewritten;
  - what another part says of a cell that was changed or deleted (Copies of cells, below);
  - the records of a refreshed pivot table's cache, which Excel fills again on open.

  What was unreachable before the save stays, and so do the shared strings and the
  pictures in cells while a worksheet is over the browser's limit for one part (64 MB) or holds comments or CDATA. The step never
  refuses a save: what it cannot read it leaves, and this section says so. A save that frees no
  string does not rewrite the strings, and one that changed nothing is the same file. As in
  Excel, a link on a cleared cell is still a link. The author of a deleted note stays in the
  sheet's list of authors while other notes are left. Acceptance: `deleted-content.test.ts` in
  the gateway (one save per kind of content, and all deletions in random orders),
  `cell-copies.test.ts` and `cell-pictures.test.ts` (the table below), `deleted-content-save.test.ts` (the editor's save),
  `sheet-deleted-content.test.ts` in the CLI (`.xlsx` and `.gladsheet`).

- **Copies of cells (2026-12-24):** the format keeps copies of a cell's content outside the
  cell, and every copy names its source. One rule holds for all (`cell-copies.ts`;
  `cell-pictures.ts` for pictures): while the cells it names hold the same before and after the
  save, each at its place in the reference, the copy stays byte for byte. Otherwise it goes
  whole, and the program that opens the file makes it again from the cells. It is written
  instead only where that is certain:
  - the save moved no row, column or cell;
  - the reference is one range, and the copy is one list with a place for each of its cells and
    a point for each that holds something. Excel leaves hidden rows out of a chart's list, so
    there a point's number does not say which cell it is;
  - every value is of the copy's kind: text among texts, numbers among numbers. A number among
    texts would need its format, and a result that is not known yet has no value.

  Texts are never compared to find a copy: only its reference says whose copy it is. A reference
  is read as ranges, unions and whole columns or rows of one sheet, and as a defined name for
  such cells. Where it leads to another workbook, to `#REF!` or to a name only Excel can compute
  (`OFFSET`), the copy is all there is and stays. A copy whose reference this save turned into
  `#REF!`, by deleting its cells, goes with them, and so does one whose reference did not move
  with its cells. A copy the save itself has written (the editor refreshes its charts) stays as
  written.

  A chart without its list still names its cells: Excel, LibreOffice and our editor draw it from
  them at opening (our editor shows its placeholder for a linked title until Excel has saved the
  file again). A program that reads only the lists, such as a file manager's preview or a script,
  shows that series empty until then. This is the price of never keeping a deleted value.

  | Copy                                                                                                                                            | Source                                 | At a save                                                                                                                                                                                                      |
  | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | chart values, categories, names, titles, labels from cells (`strCache`, `numCache`, `dlblRangeCache`, `dlblFieldTableCache`), hidden series too | the `f` or `sqref` before it           | written, or taken out                                                                                                                                                                                          |
  | multi-level categories (`multiLvlStrCache`), the data of the newer charts (`cx:lvl`)                                                            | the `f` before it                      | taken out whole: Excel fills them                                                                                                                                                                              |
  | title and series names of the newer charts (`cx:v`), the places of a map chart (`geoCache`)                                                     | the `f` before it, the map's data      | written, or emptied; the places taken out                                                                                                                                                                      |
  | text of a linked text box or shape, in a sheet or a chart, and of a linked form control                                                         | `textlink`, `FmlaTxbx`                 | written, or emptied                                                                                                                                                                                            |
  | `display` of a link                                                                                                                             | the link's `ref`                       | written, or taken out                                                                                                                                                                                          |
  | a table's `totalsRowLabel`                                                                                                                      | the cell of the totals row             | written, or taken out; without a totals row it is the only copy                                                                                                                                                |
  | a table's column name                                                                                                                           | the header cell                        | written with the formulas that name it, and as `queryTableField@name` (Table headers)                                                                                                                          |
  | a picture in a cell (`richData`, or WPS `cellimages.xml`)                                                                                       | the cell's `vm`, or its `DISPIMG` name | when no cell names it any more, its alternative text goes and a blank picture takes its place, as the lists are read by place; its file goes when nothing else shows it. Undo before the save keeps it (below) |
  | the picture of the first sheet (`docProps/thumbnail`) and the sheet names in `app.xml`                                                          | the sheets                             | taken out with every change ([office-hidden-data.md](../office-hidden-data.md), Every changed save)                                                                                                            |
  | a formula's result in its cell                                                                                                                  | the formula                            | taken out (Formula results)                                                                                                                                                                                    |
  | the text box of a note's shape                                                                                                                  | the note                               | written empty with every change of notes                                                                                                                                                                       |
  | the note that repeats a comment thread                                                                                                          | the thread                             | written (Comments)                                                                                                                                                                                             |

  The grid has no value for a picture in a cell or any other rich value, so an Undo could only write
  back what stood for it. The journal of edits therefore remembers which steps led to a cell's
  first new value; when Undo takes one of them back, the cell is the file's again and the save
  does not write it. This holds for every step, a cut, a sort and cells put in or taken out
  included. A cell that moves takes its picture along: the save moves the file's own cell, and the
  screen draws the picture where the same moves take it, and not on a cell with a new value.
  Acceptance: `a picture in a cell: …` and `a picture in a cell, …: the screen and the save have
it where the cell is` in `undo-delete-save.test.ts`.

  **Save and reopen.** In an xlsx made here, reopening restores the cell formats, links,
  notes, sheet layout, rules, drawings and print settings shown before Save. Saving again
  without an edit returns the same bytes. Acceptance (`made-here.test.ts`):
  `inserted charts reopen with their edited titles, axes, colours and labels`.
  Edit image turns, flips and crops the pixels inside the same frame
  (`a resized picture, a shape and a sparkline reopen once in their cells`).
  The theme restores both fonts and colours (`the theme colours and fonts reopen as selected`
  in `dialog-unchanged.test.ts`).
  A PivotTable shows its labels as text from the start, including leading zeroes
  (`a table keeps its style and banding beside a new PivotTable`).
  It keeps its value filter (`a PivotTable reopens with its Top 10 filter and the same ten items`).

  **Added objects.** The charts, pictures and sparklines made in the session are kept where they
  stand now: every insert, delete, cut and drag of lines moves them and what they read. Each
  operation on lines leaves one record of its mutation (`lineMoves`; Undo and Redo run the same
  mutations), with every item as it was and as the operation left it. Records leave with their Undo steps
  (`expired Undo steps release moved sparklines`). Undo takes the last record
  of its step: what is still as it was left gets its old state back, the rest only moves.
  Whether an insert and its delete cancelled each other in the save's list does not matter. The
  records of cuts and sorts go by their operation. A sparkline whose cells are gone stays in the
  list for the Undo; `toSaveSparklineAdds` gives the screen and the save those that have cells, on
  the sheet these were cut to. A sort leaves sparklines in their cells, as the save does with the
  file's, and they draw the rows that are beside them now. Acceptance: `added-objects-random.test.ts`.

  **Drawings in cells.** The file's sparklines and pictures in cells are drawn where the session's
  moves put them, by the functions the save uses (`fileSparklinesNow`, `cellImagesNow`); a copied
  sheet shows those of its source and reads its own cells, including sparklines added before
  the copy. Copy and Rename use the same rule to rewrite the sheet name in those sources.
  Acceptance: `a copied sheet reads its added sparklines from its own cells`.
  A click on such a drawing is a click on its cell (`leaves the clicks on a picture to its cell`,
  `cell-image-placement.test.ts`).
  A person puts a picture in a cell and takes it out again with the names Excel has: Place in Cell in
  the picture's menu, into the cell under its upper left corner in place of that cell's content, and
  Place over Cells in the menu of a cell with a picture, there only then. Each is one step for Undo.
  `addImage` has `placement: "inCell"` for the assistant, the CLI and MCP. A placed picture is the
  cell's own content (`custom.picture`, `apps/sheets/src/renderer/cell-picture-actions.ts`; `picture`
  in the journal's entry): it goes where the cell goes and ends with another content, and the save
  writes it as Excel does (`xlsx-cell-image-add.ts`). PNG, JPEG and GIF only. Acceptance:
  `cell-picture-place.test.ts` (Sheets), `addImage places a picture in a cell` (CLI).
  Print, Export PDF, the AI's printed render and the CLI's PDF and render show these pictures in the
  table's own cells (`print-cell-pictures.ts`): in the middle of the cell, smaller to fit but never
  larger, as on the screen; on every page a title row or column repeats on; over a merge without its
  hidden lines, and cut where the print area or a page cuts the merge. The used range reaches as far
  as the last of them, and text stops at one as at any content. One whose bytes cannot be read gives
  the notice of a missing chart. Export HTML has no pictures. Acceptance:
  `print-cell-pictures.test.ts` (Sheets).
  Cut moves file sparklines with their cells, including across sheets. Each destination
  gets a group with the same settings. Empty groups disappear. Source ranges follow the
  cut only when included in it.
  Acceptance: `Cut moves part of a sparkline group across sheets and back through Undo and Redo`,
  `Cut takes a copied sheet's sparkline and its data together`,
  `the save moves a copied sheet's sparkline and preserves group settings`.
  Copy keeps the other cells, including their text for other programs. In Sheets, Paste, Paste
  Special and Fill skip in-cell pictures, leave their destinations untouched and say once per
  operation that Cut and paste moves them. Fill up and left count picture positions from the end
  of the block. If any remaining write would replace a picture, Fill or Paste refuses the whole
  operation with a message. This includes Paste and Paste Special after Cut and pastes from another workbook.
  Acceptance: `Paste and Paste Special skip picture cells and explain once`;
  `Fill skips pictures and their destinations and explains once`,
  `Fill upwards skips the picture in a partial repeat`,
  `Fill Down refuses the whole row when it would replace a picture`,
  `Paste after Cut refuses to replace a picture`, `Paste Special after Cut refuses to replace a picture`,
  `a paste from another workbook refuses to replace a picture`.
  The assistant, CLI and MCP refuse `copyRange`, `sortRange`, `moveRange` and `removeDuplicates`
  over a picture in a cell (the CLI and MCP `fillRange` from one too), as does Data › Remove Duplicates, however few cells the range has.
  With one cell selected, Data › Remove Duplicates selects the surrounding list before opening
  the dialog. Inside a table it selects only the data rows and starts with headers unchecked.
  Without two rows it asks for rows immediately. Cancel leaves the list selected. A selection
  of multiple cells and the ranges supplied by the assistant, CLI and MCP stay as given.
  Data › Sort A to Z and Z to A take the list in the same way for one selected cell and sort it by
  that cell's column. A first row of nothing but text, one of it over numbers alone, and the header row
  of a table, stays in place (`keeps the header of a selected list in place`, `keeps the header of
one cell, by its column in place`, `sorts every selected row where the first is no header`).
  The grid's own Sort and a cut move it. A cell with a formula, such as one that shows
  `#SPILL!`, makes what it shows again and does not count. Acceptance: `cell-drawings.test.ts` (Sheets),
  `xlsx-cell-pictures.test.ts` (CLI).

  Copies that stay, and why:

  | Copy                                                                                          | Why it stays                                                                                                                                                                                     |
  | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | a chart's copy of a formula's result                                                          | the save does not know which results changed; it goes with the formula's cell                                                                                                                    |
  | a pivot table's list of items, its captions and output                                        | a pivot table shows its source as it was until Refresh, which empties the records; items are read by place by the table, its slicers and other tables of the cache, and Excel keeps old ones too |
  | the name a slicer or timeline gives its column                                                | read with the table's or the pivot table's column, whose name Excel matches                                                                                                                      |
  | criteria of filters, conditional formats, validation lists, scenarios, custom and named views | settings a person made; they act on the cells and are not a copy of one                                                                                                                          |
  | a linked picture (`cameraTool`), the preview of an embedded object                            | an image only Excel can draw; it shows other cells too, and Excel draws it again                                                                                                                 |
  | linked data types (stocks, places) and arrays in `richData`                                   | records of an outside service that name each other by place; a workbook that holds them keeps the pictures of its cells too                                                                      |
  | the data model (`xl/model`), ActiveX state, custom XML                                        | binary or foreign content no writer of ours reads                                                                                                                                                |
  | values of other workbooks, real-time data, query results                                      | the source is outside the file; until Break Links                                                                                                                                                |
  | the change history of a shared workbook (`xl/revisions`)                                      | keeping what was replaced is its purpose; Inspect Document lists it                                                                                                                              |

  Not copies, though they may read like one: the constant of a defined name, the text of a header
  or footer, and a sparkline, which has a range and no values.

- **One undo step (2026-12-24):** one Undo takes back all of an edit and nothing of the
  edit before it, and one Redo brings it again: in the grid, in the file that Save writes and
  in what the editor keeps beside them. The grid's own changes are mutations, which its
  history replays. Page settings, protection, allow-edit ranges, the theme, new tables and
  PivotTables, PivotTable layouts, the rows a filter hides and the mark that the filter goes
  to the file have none, so the code that changes them runs in `inOneStep`
  (`undo-batch.ts`): the state is read before and after, and what differs, value by value,
  goes to the end of the edit's step, or is the step when the grid changed nothing. It is put
  back after the mutations, so it stands over what they calculate on the way. The commands of
  the grid's own menu that change a filter (filter commands, inserted and deleted rows and
  columns, a moved block, a deleted sheet) are read the same way where they run
  (`app/command-gates.ts`), and a paste where the clipboard has been read
  (`clipboard-anchor-tile.ts`). What was not changed is not in the step: a zoom, Show Formulas
  and Headings are display preferences and no steps, and outlive the Undo of the print setting
  before them; hidden rows that only moved with inserted or deleted ones are left to the
  grid's own Undo, which moves them back with those that loaded since. The step is held by its
  entry of the grid's history and goes with it. What loads from the file, or a person does,
  while an assistant's run waits is not read into the run's step by it; a person's own edit in
  that time is a step of its own, and after it, or after a person's Undo in that time, which
  takes back the run so far, the rest of the run is another. Links, cell
  protection, sparklines, charts, slicer and timeline panels and row and column groups put
  themselves back, in the same step. Undo of a row height, a column width or a hidden or shown
  row or column writes no size back: it takes what the edit gave the file out of the save, so
  a size the file did not have, or did not fix, stays so. On the grid, Undo of Unhide hides
  only the lines that were hidden, and Undo of Hide shows only those that were shown; Undo of
  deleted rows or columns gives each its own size and hiding back, where Univer gave them to the
  first ones (`patches/@univerjs%2Fsheets@0.25.1.patch`). Acceptance: `undo-steps.test.ts`,
  which compares the saved file for each edit after Undo, Redo and Undo, and
  `pivot-dialog-panels.test.ts`; in a browser, `sheets-clipboard.nightly.spec.ts`.
- **How far Undo goes back (decision 2026-12-30):** 100 steps, as in Slides and Design. The
  grid's history holds every cell of a step as it was and as it is: a typed value 2 kB, a format
  of 200 cells 40 kB, a write of 50,000 cells 11 MB, so 100 such writes would hold over 1 GB.
  The newest 20 steps, as many as Univer keeps by itself, therefore stay whatever they hold, and
  older ones while together they write no more than 100,000 cells. Univer's own limit is raised by
  `patches/@univerjs%2Fcore@0.25.1.patch`. Acceptance (`undo-depth.test.ts`): `Undo goes back 100
steps, not further`, `of steps that write many cells, the newest 20 stay and older ones while
they are small`.
- **Gradient fills (2027-01-01):** a cell's linear gradient fill (`gradientFill`, also of a
  conditional format) is painted as Excel does, along its angle and over the whole of a merged
  cell, in the grid, in print and in a PDF; it was the middle color alone. The style's background
  carries the gradient beside that flat color (`cell-gradient.ts`), so a copy, a fill, Undo and the
  format painter take it along, a color put on the cell replaces it, and `formatRange`'s `fill`
  (the assistant and the CLI) shows and saves the gradient it was given, a theme color in it as
  one (`a theme color of a gradient is shown as its color and saved as the theme color`). Filters by color and the
  Fill Color button know the flat color. A gradient from the corners or the middle
  (`type="path"`, in no workbook of the corpus) still shows its flat color and is kept. Tests:
  `apps/sheets/tests/cell-gradient.test.ts` (`a gradient fill prints from its first color to its
last`, `a formatted or copied gradient is saved as one, and a color after it replaces it`, `the grid
paints a gradient along its angle over the whole of a merged cell`), Rust
  `a_gradient_fill_keeps_its_stops_and_direction`.
- **Zeros a sheet hides (2027-01-01):** a sheet with Excel's "Show a zero in cells that have zero
  value" off (`sheetView/@showZeros="0"`) shows every number that is 0 as a blank cell, whatever
  its number format, in the grid, in print and in a PDF; the cell keeps its 0 for the formula bar,
  formulas and charts, and the sheet and its copies keep the setting in the file. There is no
  control for it, so the assistant and the CLI have no op either; the sheet report tells it
  (`showZeros: false`). `hidden-zeros.ts`. Tests: `apps/sheets/tests/hidden-zeros.test.ts` (`a
sheet that hides zeros shows their cells blank in the grid and in print`, `other sheets show their
zeros`, `a copy of a sheet that hides zeros hides them too`), Rust
  `a_sheet_tells_that_it_hides_zeros`.
- **Open where the file was saved (2027-01-01):** a workbook opens as Excel opens it: on its
  active sheet, with every sheet's saved active cell selected and its view scrolled to where it
  was left. The reader gives both as the sheet's `savedView`, left out at A1
  (`native/xlsx-engine/src/glad/saved_view.rs`): the active cell is the one of the active pane,
  the place is the frozen pane's `topLeftCell`, else the view's own; a saved custom view says
  nothing about them, nor about frozen panes, and of a workbook saved with two windows the first
  one says both the sheet and the places
  (`a_workbook_with_two_windows_opens_on_the_sheet_of_the_first`). What the view does not cover
  of the frozen rows and columns is read on its own, for the columns and rows the view shows
  (`a view far from the frozen panes reads the part of each that it shows`), and installed as
  any other range, with its hidden rows, merges and formulas (`frozen-panes.test.ts`); the
  conditional formats stay with the rows in view
  (`reading the frozen rows leaves the conditional formats with the rows in view`). Cells filled
  into a sheet in the background leave the selection of the one in view, so that the formula bar
  shows its cell (`background-sheet-selection.test.ts`). Only the active cell is selected, not a saved range
  around it, so that Delete right after opening clears one cell. A right-to-left sheet gets its
  cell, not its place, and a cell outside the grid is passed over. The first file opens before the
  grid can scroll: the cells are selected at once, the places follow when it can. A save without a move of the
  person's leaves the file's selection (`a_sheet_tells_its_active_cell_and_where_its_view_starts`,
  `saved-view.test.ts`: `every sheet opens at the cell and the place it was saved at`).
- **Hidden rows without an element (2026-12-26):** a sheet whose unused rows are hidden to its
  end has `<sheetFormatPr zeroHeight="1">`: every row without a `<row>` is hidden. The reader
  gives those rows as runs in the sheet's metadata (`hiddenRowRuns`,
  `native/xlsx-engine/src/glad/hidden_rows.rs`), never row by row, and reads such a sheet to its
  end, whatever its `<dimension>` says. The grid hides the rows it has before the first
  picture is measured, and those it grows by later; a row the person showed stays shown. New
  columns take their `<col>` the same way: hidden, width and style
  (`univer-sync/file-lines.ts`). A save leaves `zeroHeight`, gives a shown or an inserted row an
  element of its own, and hides the element it must make for a cell written into a hidden row.
  Rows a paste adds past the grid's end are growth, not inserted ones: they are hidden like the
  rows below, there and in the save, and a copied sheet grows as its source does. Rows a person
  inserts there are shown. Unhide reaches
  the rows the grid has, so the rows below stay hidden. Rows with their own element keep
  their visibility and height beyond the declared dimension, even without cells. The editor
  and CLI use the existing worksheet scan to find them. On sheets with a trusted
  dimension, these rows do not count toward formula, preload or recalculation limits.
  The editor reads settings outside that dimension only through row 4,096 (one index
  wait window), so a final height marker cannot expand the grid to a million rows.
  A paste over the grid's right edge still shows hidden columns until the file is opened again.
  Acceptance (`apps/sheets/tests/hidden-tail-live.test.ts`):
  `empty rows beyond the declared dimension keep their visibility and height`,
  `a hidden row below a trusted dimension keeps formulas live`,
  `a final height marker leaves the grid and earlier hidden rows unchanged`,
  `a sheet that hides the rows it does not name keeps them hidden`,
  `rows a paste adds past the end of the grid are hidden as the rows below, there and in the save`,
  `Undo and Redo of a paste past the end of the grid leave no empty cells below it in the save`,
  `a row inserted below the last row of the grid is shown, there and in the save`,
  `a copied sheet hides the rows its grid grows by as its source does`,
  `hidden rows with an element, and hidden columns past the grid, stay hidden`.
- **Pasted HTML (2026-10-15):** a paste requests nothing from another origin, whatever
  headers the host serves. Univer reads clipboard HTML in an inert document, but its grid
  converter then puts the HTML's `<style>` into the live page to read the rules, and an
  `@import` there was fetched (Chromium, dev server). Before the converter runs
  (`_pasteExternal`, where keyboard, ribbon and Paste Special pastes end;
  `apps/sheets/src/renderer/paste-privacy.ts`), the HTML goes through
  `@gladoffice/ui/pasted-html`: style imports go and remote pictures become links as in Docs
  (docs-native-clipboard.md, Remote pictures). A paste into a cell being edited goes
  through the same pass before Univer's cell editor converts the HTML
  (`_genDocDataFromHtmlAndText`, where its keyboard and ribbon pastes end): without it, a
  remote picture stayed in the cell's rich text as a drawing with its address (Chromium,
  2026-12-17), which an export or the next open would load. The paste lands in the cell
  being edited in every browser, after the text typed there; it never goes to the grid
  instead (Firefox pasted into the grid, 2026-12-17: after a copy in another window the cell
  editor's input never got the focus back; shell.md, Shared editor File menu). A text box's
  in-place editor takes the clipboard's plain text only; the browser's own paste there
  loaded every picture, poster and background in the HTML. Acceptance: E2E
  `pasting HTML into a sheet requests nothing from another origin` (the grid, and a cell
  being edited, in Chromium and Firefox),
  `a cell editor's paste turns remote pictures into links, as the grid paste does`,
  `pasting HTML into a sheet's text box requests nothing from another origin`.
- **Pictures from other sites (2026-10-15):** a workbook never makes Sheets request
  anything from another origin, whatever headers the host serves. `IMAGE()` shows a
  picture from the file's own data (`data:`), a `blob:` URL or this site as before; for
  an address on another site (or one that does not parse) the cell shows a placeholder
  that says "Remote picture not loaded", and the formula stays as written, so Excel
  still loads the picture. Finding (dev server, Chromium and Firefox): Univer's
  `IMAGE()` loaded its URL with `new Image()` to measure it and then drew it, typed or
  in an opened workbook. The source is replaced before Univer reads it
  (`SetImageFormulaDataMutation`, `apps/sheets/src/renderer/remote-image.ts`).
  Drawing pictures whose `r:embed` relationship has `TargetMode="External"`, and
  pictures with only `r:link`, open at their anchors with the same placeholder.
  This includes pictures inside groups. The engine exposes them as images without
  package media; the renderer never reads or fetches their targets. An embedded
  copy takes precedence when a picture has both `r:embed` and `r:link`. Cropping
  and opacity of the original picture do not hide the placeholder. Saving after a
  cell edit keeps the original drawing XML and its relationships unchanged.
  Acceptance: Rust `external_embed_pictures_open_without_package_media`,
  `link_only_pictures_open_without_package_media`,
  `linked_pictures_with_embedded_copies_use_package_media`; unit
  `a linked workbook picture renders the remote placeholder without reading media`;
  E2E `linked workbook pictures show placeholders without requests and survive saving`
  (`e2e/web/remote-content-privacy.spec.ts`). Found
  to request nothing (the same test): hyperlinks (also on hover), a web query in
  `connections.xml` (even with `refreshOnLoad`), links to other workbooks, an external
  sheet background, a linked picture (`r:link`), an SVG picture whose own references
  point elsewhere (it is drawn as an `<img>`), and `WEBSERVICE()`. Acceptance: E2E
  `IMAGE() with a picture from another site requests nothing and keeps its formula`,
  `IMAGE() still shows a picture from the file or this site`, `an opened workbook
requests nothing from another origin` (`e2e/web/remote-content-privacy.spec.ts`);
  unit `remote-image.test.ts` › `a picture on another site is remote`, `data, blob and
same-origin pictures are not remote`, `the placeholder is a picture that carries the
note`, `only remote IMAGE() sources are replaced`.
- **Acceptance:**
  - `xlsx opens, edits and saves`
  - `formulas recalculate`
  - `Sheets chrome follows language and theme live`

### Sheets chrome (phase 7)

- **Scope.** The island stays an iframe and Univer stays the grid. Svelte 5 (runes) owns
  the editor frame: the header (shared `FileMenu.svelte`, quick-access Save, Undo and
  Redo), the ribbon tabs including the contextual Chart Design tab, every ribbon
  menu, the status bar with its statistics menu and zoom, the Go To button in the
  formula bar, and the dialogs the ribbon and the keyboard open.
- **Right-to-left sheets.** The vertical scrollbar
  `stands at the far left of a right-to-left sheet, off the numbers of its first column`, and Go To
  `brings a column out from under the scrollbar at the left edge`
  (`apps/sheets/tests/rtl-grid-mirror.test.ts`).
- **Saving.** Every save goes through the shell (`EditorHandle.save`), which owns
  Save, Save As and the recovery copy, as in Docs: there is no AutoSave pill and no
  editor-side recovery timer. A capture applies the whole edit journal to the
  original archive in the worker and leaves the live workbook as it is; only the
  first phase of a two-phase save (structure, then held tables, PivotTables and
  names) opens its output as a worker session (the formula-result pass, Formula
  results in the saved file, opens short-lived sessions of its own and closes them). A
  user save shows "Saving N edit(s)…" until the bytes are ready and "Saved." once the shell reports the file written; a
  background capture shows nothing. Each finished step restarts the shell's capture
  timeout. Save is enabled while the tab has unsaved changes: a committed edit marks
  them (opening the cell editor does not), a clean save clears them. Acceptance:
  `the Sheets header has no AutoSave pill`,
  `a save opens no worker session unless it is the first phase of a split save`,
  `a save clears its "Saving N edit(s)" status once the bytes are ready`,
  `a background capture shows no status, even when it fails`,
  `each finished save step restarts the shell capture timeout`. The last step of every
  xlsx save is the Office compatibility repair (architecture.md, Office compatibility on
  save): `a saved workbook gets the Office compatibility repair as its last step`.
- **One command registry.** `apps/sheets/src/chrome/commands.ts` lists the tabs, groups,
  buttons and menu options as data (the tabs themselves in `chrome/ribbon/`). Every entry runs a command string; the ribbon,
  its menus and the keyboard shortcuts all go through the same dispatcher. Strings that
  open a dialog are handled by the chrome; every other string goes to the existing
  dispatcher (`ribbon-actions.ts`), which edits the workbook through Univer's facade
  and command API.
- **Ready at the first click.** Univer starts some of its controllers only at its
  Steady stage, which it sets 3 s after the grid first draws (sheets-ui: the Format
  Painter, the fill handle, the clipboard permission checks; find and replace, the drawing
  menus, data validation's fill and formula reordering). Sheets sets that stage as soon
  as the grid has drawn (`steadyAfterFirstDraw`, `apps/sheets/src/renderer/steady.ts`), so
  a Format Painter click or a fill handle drag right after opening works. Bringing the
  stage forward only on the first command was not enough: the controllers it starts need
  a moment, and a painter click followed at once by a click in the grid still painted
  nothing (2026-11-18). Within a few hundred ms of the first draw a painter click and a
  click in the grid can still miss (C3:C2 selected, nothing painted); from about 1 s on
  they work. The work Univer defers is creating those few controllers, no download. Acceptance: `the Steady stage follows the first draw at once`, `a grid that
has drawn already is Steady at once`, `Format Painter clicked right after opening
paints the next selection` (E2E). The formula bar shows about half a second before the first
  cell is selected; a press on it in that time was lost with an error, and now the edit starts
  with the cell (`patches/@univerjs%2Fsheets-ui@0.25.1.patch`). Acceptance (E2E,
  `sheets-focus.spec.ts`): `Sheets Undo in the formula bar takes back the typing by key and by
button, and still takes keys`, which presses the bar as soon as it shows.
  While a workbook opens the frame is inert and holds no focus. Once it is open the grid takes the
  focus, unless another part has it, so that typing lands in A1. Acceptance: `the grid has the focus
once the workbook is open, unless another part took it`; E2E (`e2e/web/sheets-focus.spec.ts`)
  `Sheets: a new spreadsheet takes typing without a click`. A browser test's keys wait for this
  state: `editor()` (`e2e/web/helpers.ts`) returns once the workbook is open.
- **A new sheet** has the cell size Excel gives one (`holdToExcelLimits`), as the first sheet has and
  as it opens again, not Univer's larger one. Acceptance: `apps/sheets/tests/excel-limits.test.ts`.
- **A picture's corner** scales it in proportion, as in Excel, and an edge stretches it
  (`inProportion`, `workbook-visuals/editable-frame.tsx`). Acceptance: `a picture's corner keeps its
proportions`. The picture fills its frame, as the file has it (`a picture fills its frame, also one stretched by an
edge`).
- **A dropdown list beside the open cell editor** has no search field: it took the focus, and with it
  what was typed into the cell (`patches/@univerjs%2Fsheets-data-validation-ui@0.25.1.patch`).
  Opened by the cell's arrow or Alt+Down in the grid, as in Excel, the list has one. ↓ and ↑ go
  through the choices, Enter takes the one with the focus or the first match of what is searched
  for, a letter goes on in the search field, and Escape or Tab closes the list; the focus goes back
  to the grid each time. A cell out of view is scrolled into view first.
  `Alt+Down reveals a scrolled-away row in a frozen column`,
  `Down while the list opens cannot move the grid selection`, and
  `an input method starts in the search field from a list choice`. A choice sets the value,
  also the one the cell has already (`patches/@univerjs%2Fsheets-ui@0.25.1.patch`); only in a list
  of several choices does it take one away (`apps/sheets/tests/validation-list-choice.test.ts`:
  `choosing the value a cell's list already gave it keeps it, as in Excel`). Acceptance (`apps/sheets/tests/data-validation-dropdown.test.ts`): `Escape in the search field of a cell's list closes the list and goes back to the
grid`, `Alt+Down in the grid opens the list of a list cell`, `the keys choose from a cell's list:
arrows, Enter and a letter back to the search`; E2E (`e2e/web/sheets-focus.spec.ts`):
  `Sheets: a cell with a dropdown list takes typing in its editor`,
  `Sheets: Alt+Down opens the list of a cell, and the keys choose from it`.
- **A new rule's list looks as one from a file**, the cell's own look with the arrow beside it, unless
  another look is chosen in the panel: one click selects the cell and typing goes into it, as in
  Excel. Univer's own default is a chip, whose click opened the list and gave the typing to its search
  field. The assistant's rules are the same (`validation-dates.ts`). Acceptance: `a list rule made in
the panel looks as the same rule from a file, unless a look is chosen`,
  `an imported number rule changed to List keeps the cell's own look`; E2E
  (`e2e/web/sheets-focus.spec.ts`): `Sheets: one click on a cell with a new list selects it, and typing
goes into the cell`.
- **A drag at the grid's edge** scrolls on from 15 px before it (`edge-scroll.ts`); Univer's 60 px at
  the right took in the whole last column. Acceptance: `a range drawn in the last column in view does
not scroll the grid; at the edge it does`.
- **Bridge.** `mountEditor` mounts the Svelte frame first, so `#univer-container`
  exists before Univer starts. The React controller (`App.tsx`) then publishes a state
  snapshot to a `$state` store and renders only what stays React into slots of the
  frame.
- **Touch.** On a device with a touch screen one finger dragged over the cells scrolls the
  grid (`touch-scroll.ts`, loaded once the grid stands; Univer's desktop grid would select);
  a tap selects a cell, and a press held still for 500 ms selects as the finger moves on. Held
  still and lifted, a press on a cell, a header or a sheet tab opens the menu a right click opens
  there, with the same selection. The scroll bars and the headers keep their own drags, and a mouse
  and a pen work as before. A finger is wider than a pointer: it takes the fill handle from 12 px
  around it, and a header's edge shows its grip as the finger comes down. A picture, a shape or a
  chart moves with a finger only once it is selected; until then the grid has
  the finger, although the scroll draws the picture anew: a drag scrolls, a tap selects. The open
  sheet's tab, held,
  follows a finger to its new place. Another sheet opens at a tap on its tab or a press held there,
  not as the finger comes down, so a swipe over the tabs scrolls them and opens none (`a swipe over
the sheet tabs opens no sheet; a tap and a held finger do`; E2E `Sheets: a swipe over the sheet tabs
opens no sheet, a tap does`). A swipe starting on cells glides to a stop after release. A touch,
  the grid edge, reduced motion or closing the workbook stops it. Two fingers over cells zoom
  from 10% to 400%, keeping the same point under their middle. Returning to the saved
  zoom clears the zoom edit (`returning to the original zoom leaves no unsaved change`,
  `ribbon-view-review.test.ts`). Acceptance
  (`apps/sheets/tests/touch-scroll.test.ts`): `a swipe glides more slowly to a stop`,
  `a touch stops the glide`, `the grid edge stops the glide`, `reduced motion stops the glide`,
  `closing the workbook stops the glide`, `a swipe the system cancels does not glide`,
  `a pinch keeps the sheet point between the fingers within the zoom limits`,
  `a one-finger drag scrolls the grid and selects nothing`, `a tap reaches Univer as one press
where the finger came down`, `a finger held still selects as it moves on`, `Android's own long
press, which may come first, selects too`, `lifting either finger ends the pinch without a tap or glide`,
  `the fill handle, the scroll bars, a mouse and a pen keep their drags`,
  `a finger held still and lifted opens the menu, and a range it
was on stays selected`, `a finger held still on a sheet tab opens its menu, which an iPhone does not
ask for`, `a finger on a header hovers first, which is when Univer shows the grip of an edge`, `a
drag from beside the fill handle fills, and a tap there is the cell's`, `a finger passing over a
picture scrolls, a tap selects it, and it hears of neither`, `a selected picture has its fingers to
itself`, `a picture drawn anew under a finger
keeps no finger: the scroll and the next tap go on`, `a press on a picture never means the fill
handle, wherever in the picture it is`; E2E (`e2e/web/phone-touch.spec.ts`)
  `Sheets: the grid glides past the swipe`, `Sheets: a pinch zooms about the cell between the fingers`,
  `Sheets: a finger scrolls the grid, and a tap selects a cell`, `Sheets: a finger held still opens
the menu of the cells`, `Sheets: a finger widens a column by its edge`, `Sheets: a finger scrolls
from a picture, again and again, and a tap still selects a cell`, `Sheets: a tap on a picture selects
it, and a mouse passing over it then drags nothing`.
- **Objects while scrolling.** A scroll leaves a chart, picture or shape in place as long as its
  size and its place in the sheet are the same; Univer moves the node along. Where row heights
  read in by the scroll have moved one, it is put in again together with those after it, so the
  order they lie in stays. An edit, a filter, a resized or hidden line and a sheet switch put all
  of them in again. A chart measures its text before the first paint. Acceptance
  (`apps/sheets/tests/scroll-keeps-objects.test.ts`): `a scroll leaves every object whose place
is the same`, `an object whose lines moved is put in again, with those that lie over it`, `an
object that is gone, or its whole sheet, is taken out`, `an object a change has marked is put in
again`; E2E (`e2e/web/sheets-scroll-objects.spec.ts`) `charts and pictures keep their nodes while
the sheet scrolls`, `an object left in place by a scroll lies where a new one would`.
- **Charts over formulas.** At the end of a calculation the charts whose ranges hold a cell it has
  written are read again, all at once, and the new results go into the chart's stored copy as an
  edited number does. A calculation of a workbook nobody has changed writes nothing into its
  charts. A chart the file holds no values for reads its cells once they have loaded. A formula
  error is a gap, as in the stored points of a file. Where the file's cached value stands in for
  a formula the engine cannot compute (`formula-cached-fallback.ts`), a chart reads that value for
  its numbers and categories too, until an edit ends the fallback for cell and chart alike.
  Rows or columns inserted or deleted among its cells give a chart a point more or less at once,
  on the sheet and in its stored copy (`a chart over a deleted or inserted row has a point less or
more, also one edited before`).
  Each range read checks the edit journal at most once for changes to formula inputs.
  A save waits for results still on their way, at most 2 seconds and only with a chart, and lets
  the charts read them first.
  The CLI and MCP do the same after a batch that changes values (`xlsx-chart-results.ts`): where a
  row or column of cells a chart plots holds a formula, the engine calculates it in the file as it
  was and as it is, and a chart gets the results that are others, or that the save took out. With
  the same results the chart stays byte for byte; what the engine cannot compute, and a workbook
  with array formulas, keeps the file's numbers. Each series is judged by its own reference. The
  file writer (`cell-copies.ts`) knows no results and takes no numbers out for a formula it did not
  write. The engine calculates each of the two workbooks once: which functions it lacks is asked of
  an empty one. Acceptance (`packages/cli/tests/xlsx-chart-formulas.test.ts`): `a batch gives a chart
the new results of its formulas, and each series its own`, `a batch has the engine calculate each
workbook once, however many sheets and charts`, `a chart whose formulas give what they gave stays
byte for byte`.
  Acceptance (`apps/sheets/tests/chart-formula-results.test.ts`): `a formula error stays the gap the file
has, in another calculation and its Undo`, `a chart with cached values shows and saves
the new results, redrawn once`, `a save right after an edit has the new results in its charts`, `a
chart without cached values is redrawn once, and nothing is
written into it`, `a chart over other cells is left alone`, `a calculation without an edit, as
after opening, changes no chart of the file`, `a chart without cached values reads its cells once
they are loaded`, `a chart reads the file's cached value for a formula the engine cannot compute,
until the cell is edited`. The fallback that calculates a large workbook without the grid's engine
  announces no results: there a chart follows the cells the user edits only.
- **Floating panels.** The chart Format pane and Select Data, Find and Replace, the
  slicer and timeline panels, and the Watch Window are Svelte too
  (`src/chrome/panels/`). They render after the frame's `<main>`, where the React
  panels were, with the same classes and positions. The controller publishes their
  data in the snapshot: the find service once a session first reveals the panel, the
  open chart panel with its chart resolved live (pending edits applied), the slicers,
  the timelines, and the watched cells (null while the Watch Window is closed). Every
  edit goes back through `ChromeActions`. The slicer and timeline field pickers are
  chrome dialogs (`pivot-field-picker`) opened by the controller; a pick that fails
  says why in the picker. Acceptance:
  - `Find and Replace steps through matches, lists them and replaces from the Replace tab`,
  - `Find and Replace registers its panel with Univer only while revealed`,
  - The Format pane goes to the chart that is selected, and closes when none is; what was typed in
    it before is the earlier chart's: `the open Format pane follows the selected chart` (unit and
    E2E, `sheets.spec.ts`),
  - `the Watch Window lists watched cells and refreshes their values`,
  - `a slicer toggles members, selects all and is removed from its panel`,
  - `a timeline selects a month and Shift extends the range`,
  - `the field picker creates a slicer or a timeline and shows why a pick failed`,
  - `the chart Format pane edits the selected element and commits fields on blur`,
  - `Select Data reorders, adds and removes series and applies them as one edit`,
  - `the floating panels open over the grid and act on the workbook` (E2E).
- **Stays React, for now:** the selection Ask prompt (the AI assistant is the shell's
  agent dock), and the grid overlays (charts, pictures, cross-highlight, trace
  arrows, validation lists), with the controller (`App.tsx`) itself. Univer's own UI
  is React as well, so React stays in the Sheets bundle.
- **First open.** Opening a workbook downloads only what shows and edits cells: the
  Svelte frame, the React controller, Univer with the plugins that draw workbook content
  (conditional formatting, data validation, filters, tables, drawings, notes, sort),
  the xlsx engine with its WASM, and the English dictionaries. Everything else is reached
  through `import()` on first use:
  - the save request schema, when the bridge first checks a save or recovery copy
    (`apps/sheets/tests/save-schema-load.test.ts`, `loads the save request schema on the first save`).
    The first edit fetches it for offline use even on a metered connection
    (`apps/web/tests/editor-preload.test.ts`, `the first Sheets edit keeps the save schema offline`);
  - the dictionaries of the UI language and any language switched to later, loaded before
    the frame mounts and before a switch takes effect, so no label shows a key or a
    second language;
  - every dialog body under `src/chrome/dialogs/` (Format Cells, PivotTable, Name Manager,
    Insert Function, Goal Seek, Symbol, Icons with its icon catalogue, Equation with its
    math converter, and the rest);
  - the floating panels: chart Format and Select Data, Find and Replace, slicers and
    timelines with their field pickers, and the Watch Window;
  - Find and Replace itself: Univer's find plugins, registered on the running workbook,
    with the app's find bridges (the search of a streamed workbook's unloaded rows, the
    search as you type in Replace, the reveal below frozen panes), when Find or Replace is
    first asked for (Ctrl+F, Ctrl+H, Home › Find and Replace, command search). The shell
    fetches the chunk while idle after the opening (`likelyAfterOpen`); a request made
    before it has loaded waits for it and still opens Find, and a load that fails says so
    in the status bar. Tests: `Find opens on the first request, before its code has
loaded`, `Find opens at once after the sheet opens`, `Sheets first open excludes Find and
Replace`;
  - the Region's reading of a paste from outside (`region-paste.ts`) and Text to Columns,
    fetched while idle after the opening. A paste made before that waits for it; if it cannot
    load, the status bar says so and nothing is pasted, as the numbers would be read wrongly.
    Test: `Sheets first open excludes the reader of a paste and Text to Columns`;
  - the EMF and WMF picture converter, when a workbook or page header holds such a
    picture;
  - the workbook visuals (`WorkbookVisuals.tsx`: charts, pictures, shapes, text boxes,
    sparklines and in-cell pictures, with their editors), when a workbook has any or one
    is added: a workbook without them never downloads that code. What the rest of
    the editor asks of them (the selection, a drag or chart edit in progress, the frames
    printing places) lives in `visual-state.ts`, which stays in the first open. Tests:
    `a workbook without visuals does not load the visuals code`, `a workbook with a
chart loads the visuals code and shows the chart`;
  - the CSV pipeline with its zip writer (a CSV or TSV file, a new workbook, Data ›
    From Text/CSV), save planning, PivotTable definitions, and printing and PDF export;
  - Insert › Shapes: the gallery's shape library and the draw mode with the shared preset
    geometry, when the gallery first opens and when the first shape is drawn (on-use
    parts, `onUseAfterOpen`). Test: `shapes gallery inserts the picked rectangle on click,
saves its drawing and undoes`;
  - scrolling with a finger, on a device with a touch screen (Touch, above).

  A ribbon command or shortcut that opens a lazy dialog shows the dialog's dimmed
  backdrop at once, marked `aria-busy` with the progress cursor, until the card appears;
  Escape closes it while it loads. The shell prefetches the lazy chunks with the editor
  (`editor-preload.json`), those its engine worker loads on first use included (the CSV
  import, the save plan and the repair: a worker's chunks are named only in its own
  code), so a prefetched Sheets still opens them offline. The build
  computes Univer's three CJK character classes (`cjk-regex`) once instead of shipping
  the Unicode tables they are derived from (`apps/web/config/cjk-regex.ts`), and leaves out
  the language detection (`franc-min`) Univer runs on every text only to hyphenate, which
  no text of a workbook does (`apps/web/config/franc-min.ts`). The size of
  the first open is a budget (`quality.md`, Budgets). Acceptance:
  `Sheets loads the dictionaries of the UI language on demand`,
  `a lazy Sheets dialog shows a busy backdrop until its card loads`,
  `precomputed CJK character classes match cjk-regex`,
  `the build leaves out the language detection of Univer`,
  `Sheets first open stays within its Brotli budget`.

- **Strings.** The chrome reuses the Sheets dictionaries (`zh` defines the key set, 21
  languages). A string the dictionaries lack goes into `src/chrome/strings.ts` (English
  source) with one shard per language under `src/chrome/i18n/`. English is the only
  dictionary in the first-open bundle; the others load per language (First open).
  Univer's own panels and notes never name Univer: every string of its language packs
  that does says GladOffice instead, in every language. Three of its strings come from
  the Sheets dictionaries in all 21 languages, the six Univer has no pack for included
  (their Univer UI is otherwise English): the clipboard permission note ("Please allow
  GladOffice to access your clipboard."), the Name Manager panel title (the en pack
  says "Manager named") and the data validation panel's "Advanced options" (the en pack
  says "Advance options"). The bar of a calculation longer than a second is labelled
  "Calculating…", a text of its own in the Sheets dictionaries, at each of its stages:
  no pack of Univer 0.25 has its labels, in any language, so it showed
  `sheets-formula.progress.done` (`the progress of a long calculation has a label in every
language`). Acceptance (`univer-locale-switch.test.ts`):
  `no Univer string names Univer in any language`,
  `Univer's clipboard note, Name Manager title and Advanced options come from the Sheets dictionaries`.
- **Existing settings.** Accepting a dialog without editing a file's settings leaves the
  grid, Undo and saved workbook unchanged, including values the controls cannot represent.
  Header & Footer opens with the printed sections and writes only the half edited; in that
  half a font or size of the file goes, the words and pictures stay. Name
  Manager enables Update after an edit.
  Acceptance (`dialog-unchanged.test.ts`): `accepting untouched %s keeps the workbook and Undo`,
  `an edited %s keeps the other half, and the words and picture of its own sections`.
- **Notes.** Shift+F2 (and New Note) opens Univer's note popup on the active cell with
  its text area focused, and the keys typed right away are the note's text, however busy
  the page is. Univer's note view read the note in an effect after its first render: on a
  busy page the first keys went into a text area React did not control yet, and the late
  update then reset it to the note's old text, so the note was saved empty (Alpha
  candidate run, 2026-12-14). `patches/@univerjs%2Fsheets-note-ui@0.25.1.patch` reads it
  before the first render. Acceptance: `text typed as the note popup focuses is kept`
  (`sheets-note-popup.test.ts`), `Sheets Shift+F2 opens the note editor on the active cell`
  (E2E, `sheets-keys.nightly.spec.ts`).
  A note follows its cell when a block is moved, a range sorted, or rows, columns or cells
  inserted or deleted, and is saved there with its author; the file's own comments never
  move by themselves, so any of these saves the sheet's notes again. While no note of the
  sheet is new or edited, the save changes only the cell and the box's place of each one, so
  their fonts, box sizes and which are always shown stay. A new or edited note is written as
  plain text, a new one in a default box; an edited one keeps its box, and the other notes stay
  as they were (`an edited note is saved with its new text and leaves the other one as it was`,
  `a new note leaves the others as they were and gets a box of its own`,
  `a new note in a deleted one’s cell has a box of its own, an edited one keeps its box`: the grid's
  note id tells the two apart, also on a copied sheet or when the words are the same,
  `a replacement note on a copied sheet gets a new box in the editor`). Undo of the deletion
  restores the original box and picture (`Undo restores the picture note and its box while the copy keeps its replacement`). The reader takes a note picture
  from `legacyDrawing` even when a header picture has its own drawing (`note_picture_beside_a_header_picture`).
  A note that a sort takes to another cell in the same save keeps its fonts and its box with
  the picture in it
  (`a note a sort moved keeps its fonts and its box beside an edited one, and a copy has none`,
  `a picture goes with its note when a sort moves it, and a new note in its cell has none`). The CLI
  and MCP move and delete the notes of changed rows and columns in the same way
  (`moveSheetNotes`, `src/glad/move-notes.ts` in the gateway). Deleting a note with `setNote`
  and writing another in the same batch gives it a new box, including on a copy
  (`a replacement note on a copied sheet gets a new box and an edited one keeps its box`).
  A threaded comment keeps its thread and replies at the note's cell. Its words never stay
  in the file once its note is deleted, with its cell, its row or its sheet, or another note
  is written in its place: the thread goes with its replies, an empty thread part with its
  relationship and content type, and a person no thread names any more from the workbook's
  list (`src/glad/threads.ts`). An edited one becomes an ordinary note: a thread's words are
  signed, and GladOffice does not know who is typing. A name stands only on words that are
  exactly as they were: the note keeps its author only while the first comment is there whole,
  and a reply has its writer's name before it ("Anna Berg: …") only as a whole reply; with the
  same words by two people and one of them gone, there is no name. The save says that threads became notes, as their dates and
  "resolved" mark go (`appThreadsBecameNotes`; once, and again when there are more). A copied
  sheet has threads of its own, each known by the one it was copied from. Acceptance
  (`threads-removed.test.ts` in the gateway, `moved-block-save.test.ts`,
  `collect-note-states-author.test.ts`, `xlsx-notes.test.ts`):
  `leaves no word, no reply and no person nobody else names in any part`,
  `goes with its row, also when another note takes its cell`,
  `goes with its sheet, and the last one takes the list of people`,
  `becomes an ordinary note, as nobody else may write in a thread`,
  `names a writer only before exactly their words`,
  `gives no name to words of two people when one of them is gone`,
  `are known in a copied sheet by the thread they were copied from, where rows moved too`,
  `of a copied sheet stay the note of their thread, moved and edited before the save`,
  `are a copied sheet's own, and a deleted one leaves the copy only`,
  `notes of a moved block are the file's own where they moved, over the notes that were there, and back with Undo`,
  `notes of a moved block are saved with the row a sort or an inserted row gave them`,
  `keeps the author of a file note that moved, edited or not`,
  `a thread and its replies follow the cell of its note`,
  `notes that only moved keep their fonts, their box and that they are shown`,
  `a removed note goes with its box and leaves the other one as it was`.
- **Filters.** Criteria that go with their columns, as beside an inserted one, hide the rows they
  hid. Deleting the only criterion restores its rows in the grid and on save
  (`deleting the filtered column restores its rows in the grid and on save`). On insertion
  the rows are not filtered anew, which hid every row not yet loaded. Acceptance
  (`filter-loading-live.test.ts`):
  `a column inserted in a filtered sheet that is still loading hides no other rows, nor does its Undo`.
  A new colour filter blocks saving (`made-here.test.ts`:
  `Save asks to clear a new colour filter and keeps the fill after Clear`).
  The grid shows a filter's values and conditions. A criterion of the file it has no
  form for (date groups, top 10, dynamic, colour and icon ones) stays in the grid's filter as the file
  writes it, with its column. Setting or clearing that column's filter, clearing the whole filter or
  taking it off removes it, and Undo brings it back; until then every save writes it. The filter
  panel shows such a column with every value ticked. OK with all of them ticked leaves the criterion.
  Each limit of a custom condition stays with its operator in the panel. OK without a change
  leaves the same rows visible, keeps the file byte for byte and adds no Undo step
  (`filter-panel.ts`, `patches/@univerjs%2Fsheets-filter-ui@0.25.1.patch`, `filter-panel.test.ts`:
  `OK without a change keeps a top 10 of the file, Clear takes it away`,
  `OK on an unchanged OR filter keeps its limits, rows and file without an Undo step`). The rows the
  file hides stand until a filter is set, cleared, applied again or moved; from then on each
  column's test is asked of the cell's present value, and a row is hidden when one says no
  (`packages/sheets-core/src/sheet-filters.ts`). A date group, a month and a quarter compare the parts of the date (from 1904
  where the workbook counts so), and a listed number is found in the
  notation of whoever saved the file (`4,00` is `4.00`). A condition such as greater than "Apple"
  compares texts in the order Sort has (Region formats); Univer lets none through. Top 10, averages and
  spans such as this week keep the limits the file holds: a changed cell or another column does not
  count them again, and neither does applying the filter again. The grid tests a colour or icon
  against the fill, font colour or icon shown on each cell, even when values are equal.
  A pending colour or icon lets the row through. A black font filter matches automatic and theme black.
  Acceptance (`format-file.test.ts`): `a filter change distinguishes equal values by their fill and icon`,
  `a filter change keeps rows visible while colours and icons are pending`,
  `a black font filter includes automatic and theme black`.
  An unknown criterion stays in the file and lets every row through at that first change.
  A row hidden by hand stays hidden when the filter changes, moves, is taken
  off or goes with its header. The sort and the hidden buttons are kept by the save, while a filter
  covers the same cells (`keepFilterParts`), also when it was dragged elsewhere with them: one taken
  off and set again over the same cells has them back, though neither hides a row. A table's filter:
  spreadsheet-screen.md. Acceptance: `filter-kept-criteria.test.ts`; Rust:
  `a_filters_unshown_criteria_come_as_the_file_writes_them`.
- **What moves with rows and columns.** A conditional format, validation, note, filter or
  name of the file stays the file's until the user edits it: rows or columns inserted, deleted
  or dragged are no edit of it. The save moves the file's own (its formulas, Excel 2010 rules,
  sort order and top-ten filters with it), and an Undo leaves nothing to save. On the screen
  the rules of every sheet move by the same function (`moveRule`, Moved references), in place
  of Univer's own movers, which kept a rule's formulas as they were and split its ranges
  (`line-moves.ts`). An edit of a rule writes the sheet's whole set, so it waits until the file
  has given its own; rules read after rows moved are put where they are now
  (`moved-file-state.ts`). Acceptance (`line-moves.test.ts`):
  `the file is saved as the CLI saves it, and Undo leaves nothing to save` (six workbooks, each
  move), `is an edit, also after rows moved and came back` and `is an edit after a moved row`
  (each kind of edit); `rules read after rows moved stand where the save will have them`
  (`protected-ranges.test.ts`),
  `blocks changes of conditional formats until the file has given its own`
  (`lazy-gate.test.ts`).
  A link stands with its cell on the screen too, and opens the cells it opened, from every
  sheet; an Undo of deleted rows brings both back (`moveLinks`, `edit-journal-structure.ts`).
  Acceptance (`moved-block-save.test.ts`):
  `stand with their cells and open the cells they opened, also from another sheet`,
  `go with a deleted row and come back with Undo, their own place too`,
  `open the cells of a moved block where it went`. A sort in the file takes the link of one cell
  along too, and leaves one over several cells (`move-cells.test.ts`:
  `take the link of a cell along, one of several cells stays`). So do a print area and title rows set before
  the save (`edit-journal.test.ts`:
  `a print area and title rows set in the session follow rows and columns, also with Undo`).
  In the file one function moves every place of a sheet that holds a cell position
  (`moveSheetParts`, `src/glad/move-sheet.ts`): one line of a table for each element, so that a
  new one is one more line. Beside merges, links, rules and sparklines these are allow-edit
  ranges, ignored errors, watched cells, scenarios, the filter with its columns and sort, page
  breaks, consolidation sources and the cells of a control. A list that loses its last entry
  goes with it. Outside the sheet follow linked text boxes, charts of both kinds with the ranges
  of a filtered chart, form controls, the cell a query of a connection reads its parameter from,
  single XML cell mappings, named sheet views' filter and sort ranges and columns, the active
  sheet's embedded display area (`oleSize`), the input cells of a data table, and a PivotTable, which
  goes with its report filters and keeps its size. The save refuses to insert or delete rows or
  columns inside that block, including the
  blank row between the filters and the body. A name, formula or text box whose cell is deleted
  reads `#REF!`; a filter whose header row is deleted goes and shows the rows it hid; a break on
  a deleted line goes. An insert that would push content past the last row or column is
  refused, one that pushes only formats is not. An array formula cut in two is refused too.
  Rows deleted around rows a filter hides leave these their notes
  (`rows deleted around rows a filter hides leave the notes of these`).
  Every note goes to its new cell before the editor's list of notes is written, so notes with
  the same words keep each its own look and picture. Acceptance (`move-sheet.test.ts` and
  `move-save.test.ts` in the gateway):
  `in linked text boxes, whose own sheet is the one they stand on`,
  `in charts of both kinds and in the ranges of a filtered chart`,
  `in the cells of a form control, and leaves those of another sheet`,
  `in the cell a query reads its parameter from`,
  `XML cells, a named view and the embedded area follow rows, columns and a block`,
  `deleting the last mapped cell drops its part and leaves the named view`,
  `in the place of a pivot table, which keeps its size`,
  `in the input cell of a data table, which is marked when it is deleted`,
  `and a name, formula or text box whose cell is deleted reads #REF!`,
  `keep each its own look when the first is deleted`,
  `a moved note keeps its picture when another one is written`.
- **Moved blocks.** What belongs to a block of cells follows it when it is moved on its
  sheet (a drag, a cut and paste, cells inserted or deleted), on the screen, in the file and
  back with Undo: its links, the chart ranges and names wholly inside it, its notes, data
  validation and conditional formats. A reference in a formula or a name to a range only partly
  inside stays, and so does a chart that reads cells the block covers. Rules belong to cells: of
  a validation or conditional format the block takes only a part of, that part goes along and
  the range is split (B3:B5 moved out of B2:B9 to F3 leaves `B2 F3:F5 B6:B9`), and the cells it
  covers lose theirs, as in Excel
  (`takes along the part of a rule whose cells move, and drops the part a block covers`). A table
  wholly inside goes along with its filter and its sort, also one made in the same session, and so
  does the sheet's own filter; of one the block takes only a part of nothing moves but the cells.
  A drag that touches the sheet's own filter is an edit of that filter: the save writes it and the
  rows it hides as the screen has them. A drag that would lay a table over another or over that
  filter is refused at once, and by the save, and so is a cut and paste (`table-paste.test.ts`:
  `is refused at once where another table stands, a copy and another place are not`); what
  overlapped before it, as a filter inside its table does, refuses none. The journal keeps the
  move as one operation in order with the others, and an Undo takes it out again (a block
  dragged there and back by hand is two moves). The save moves the cells, the links (a link
  the block covered goes), every reference of the chart parts and the names the editor cannot
  hold; print areas, print titles and page breaks stay where they were. Both sides ask the
  same function (`move-references.ts`). A block moved to another sheet takes its cells, formats
  and links along, including its single-cell XML mappings
  (`a mapped cell cut to another sheet keeps its mapping`, `move-save.test.ts`). A formula it carries qualifies the old sheet's local names with that
  sheet's name and leaves workbook names alone (`a formula taken to another sheet keeps its
original local names`, `names-like-functions.test.ts`). The save splits validations and conditional formats at the cut, replaces
  destination rules inside the block and puts arriving formats after surviving ones.
  Validation formulas that read another sheet use x14. A cut that would require a
  new sheet reference in a plain conditional format is refused by the command line; the app's save
  leaves that format out. Acceptance:
  `a cut keeps validation bounds on the source and refuses a plain format across sheets`.
  Notes stay on the old sheet. The grid refuses a move
  to another sheet if the cut contains a whole table or touches its headers or totals, including
  tables just created or on a duplicated sheet. Copy, Paste Special Values or Formats and cuts
  of body cells still work.
  Undoing a cut and paste of formulas removes the move and leaves no formula edits in the
  journal. With no other edits, the save returns the original bytes. Acceptance
  (`table-paste.test.ts`): `Cut across sheets warns and preserves bytes even with the last row filtered`,
  `Paste Special copies a cut header across sheets without moving it`,
  `Undoing a formula paste leaves no destination edits`;
  (`moved-block-save.test.ts`):
  `links and chart ranges of a moved block follow it on the screen and come back with Undo`,
  `links and chart ranges of a moved block Undo brings back what the block covered, and leaves the chart that reads it alone`,
  `links and chart ranges of a moved block Undo of a deleted row and then of the move brings back both charts and the covered links`,
  `links and chart ranges of a moved block moved back by hand: the covered link stays gone, as the block took its place`,
  `links and chart ranges of a moved block are saved as one move, in order with the inserted rows`,
  `a moved block in the file takes its links along, over the links that were there`,
  `a moved block in the file takes along the chart ranges and names wholly inside it`;
  (`line-moves.test.ts`: such a move is no edit of the rules and notes)
  `a dragged block takes its rules and notes along in the file, and Undo leaves nothing to save`;
  (`table-drag.test.ts`) `Undo and Redo take the table back and forth`,
  `a part of a table leaves it where it is, with its filter`,
  `a table made in the same session goes along, and none lands on another`,
  `a column inserted in it stays in its place, and formulas go on reading it by name`,
  `the filter of the sheet goes along with a block that holds it, on the screen and in the file`,
  `the filter of the sheet takes in the rows of a block laid over its end, on the screen and in the file`,
  `the filter of the sheet switched on inside a table keeps no drag from the sheet, and goes along with that table`,
  `the filter of the sheet and a table are not laid over each other, and go along together`,
  (`table-lines.test.ts`) `inserted columns use the first free names in the grid, formulas and file through Undo and Redo`,
  and for inserted and deleted rows and columns the cases of `a table made in the same session`,
  which also gives an inserted column the first free `ColumnN` as its name and its header, and
  leaves cells where the header row or every row of data is deleted; whole rows dragged so that
  a table and its header would part are refused at once, for a table of the file too
  (`rows dragged, its header out of it: only a header parted from it is refused`);
  (`table-headers.test.ts`, a table on a dragged block)
  `goes along with its filter and its sort, and keeps its columns`,
  `is refused where another table stands`,
  `has the header of a new column where it stands after all operations`;
  (E2E, `sheets-notes.nightly.spec.ts`)
  `Sheets a moved block takes its conditional format, link and note along in the saved file`.
- **Tables and their lines (2026-12-25).** Deleting rows or columns so that a table of the file
  would lose its header row, all its rows of data or all its columns is refused at once, with a
  message, for a person and the assistant alike: no save can write it, and before, only the save
  said so. Rows a filter hides are not deleted and count as left. The totals row can be neither
  deleted nor parted from its table by dragged rows, as no save writes that yet; a table dragged
  whole takes it along. A table made in the same session
  goes instead and leaves its cells. Acceptance (`table-lines.test.ts`):
  `the totals row of a table of the file`,
  `of a filtered table the assistant deletes the rows that are shown, as a person does`,
  `a deletion the save cannot write is refused at once: a file's table` (its header row, all its
  rows of data, all of it, all its columns; the assistant is told so, and other lines go).
  On the screen a table stands where the save puts it, also after rows deleted across its end and
  whole rows dragged past it, in it or with it, and Undo puts it back: Univer cut one row too many
  or left it where it was, and took rows deleted on another sheet from the tables of the open one.
  Acceptance (`table-lines.test.ts`):
  `tables stand on the screen where the file has them, and are back with Undo` (columns deleted
  while another sheet is open too), `a table made in this session goes from the screen without`
  its header row or all its rows of data.
  Typing or pasting against the bottom or right edge takes the empty strip into the table as a
  separate Undo step. Totals stop downward growth. Data, merges, tables and PivotTables block it.
  A formula below that reads the table stays outside it. Later moves act on the grown area.
  **Tables that grow (2026-12-31).** Rows at the end of a table's data (typed, pasted, or added by
  the assistant, the CLI or MCP with `addTableRow`) take along every reference to a whole column of
  that data, with or without its header row, as in Excel: in formulas of all sheets, names, charts,
  sparklines and the formulas of rules (`grow`, Moved references below). A reference to a part of
  the column, to more than it, or to one cell stays. Two exceptions are ours: a range with only its
  first row pinned (`B$2:B10`) is a running total and stays, where Excel lengthens the one in the
  last row and so breaks it; and a rule's reference grows only with both rows pinned, as another one
  means other cells in each cell of the rule. Columns at the right edge lengthen nothing. A
  PivotTable over the whole table reads the table itself, with its new rows and columns
  (spreadsheet-screen.md, A new PivotTable). Not lengthened in the file: references on another sheet too large
  to rewrite (over 64 MiB of XML), which read what they read before. Acceptance
  (`packages/xlsx-gateway/tests/grow-references.test.ts`) the cases of `a table that grows`;
  (`apps/sheets/tests/reference-growth.test.ts`)
  `typing under a table takes references to its whole column along, with Undo and in the file`,
  `lines inserted before and after a growth, and a renamed sheet, leave the file as the grid`,
  `the Undo of a growth keeps a formula that was as long, also after a rename and its Undo`,
  `the charts read all rows of the column again, also after an Undo`,
  `a formula written in the session grows, and comes back as it was`,
  `a calculated column that reads its whole column has one formula in all rows`,
  `the assistant’s addTableRow at the end takes them along too`;
  (`packages/cli/tests/xlsx-table-growth.test.ts`)
  `addTableRow at the end takes references to the whole column along: cells, names and charts`,
  `a block moved in from another sheet before the growth is read as part of the column`,
  `so does a table made in the same batch, and a row put in further up does not twice`.
  The save appends only the remaining difference after moves, using the current headers.
  A duplicate takes each file table's range at the time of copying. Later growth stays on the
  sheet where the entry was made.
  Only grid entries grow tables. A new column takes its header text or the first free ColumnN.
  Acceptance (table-growth.test.ts): `typing grows a table and Undo keeps the entry`,
  `a duplicate keeps the grown range when the source grows again`,
  `typing on a duplicate grows only its table`, `Undo of a duplicate keeps the grown source table`,
  `a session table takes a header and names the next column`, `paste grows by two rows`,
  `totals and occupied edges stop growth`, `file columns grow only across empty cells`,
  `delete the grown row`, `insert above the grown row`, `insert in the middle`, `delete in the middle`,
  `delete the grown column`, `rename the grown column`, `grow before and after an insert above`,
  `grow a moved table and insert above its last row`, `sort the grown table`, `a SUM below stays outside: =SUM(B2:B10)`.
  Rows inserted into a table or added by grid growth inherit column formats and validations.
  The source for formats and validation is the preceding data row, or the next at the top.
  Acceptance (table-growth.test.ts): `type inherits table column formats and validation`,
  `insert inherits table column formats and validation`.
  Empty cells in calculated columns receive their formulas in the same
  Undo step, by the rule of `sheet apply addTableRow` (`calculatedSource`): the formula of the row
  of data directly above, else directly below, else none. The reader says which columns have a
  `calculatedColumnFormula` (`calculatedColumns`). For a table made in the session, insertion and save
  infer a calculated column when every data row has the same row-relative formula. The save
  writes the first data formula without its leading equals sign.
  Acceptance: `a session table fills only uniform calculated columns` (table-lines.test.ts),
  `writes only complete row-relative formulas into the table` (xlsx-table-add.test.ts).
  Acceptance (`calculated-columns.test.ts`): `rows inserted into a table of the file get the formula
of the column`, `stay empty between exceptions, outside the table and in other columns`.
  A save writes `#REF!` for a reference to a deleted column of a table, or to a table of the
  session that went with its header row, in cells, calculated columns and names, as Excel does,
  which repairs a file that names what is not there. The CLI writes the same. The grid shows the
  formula with its words and the value `#REF!`, so an Undo leaves nothing to put back; a column
  that got the deleted one's name takes its formulas over, those typed before and after alike. Only
  the headers at the save count. While a column deletion remains in effect, a name none of the
  table's columns has is `#REF!`, be it the file's, a new header or an inserted column's. Undoing
  the last such deletion leaves even a name the table never had as written. Where
  a header is a number, a formula, empty or there twice the editor cannot tell what the save will
  name its column, and leaves the reference as written. A sheet too large to rewrite keeps the
  deleted name. Acceptance (`table-lines.test.ts`):
  `a column that has the name of a deleted one is read by the formulas that say it`,
  `what names a deleted column or table is #REF! in the file, and has its words back with Undo`,
  `Undo of the last column deletion saves a name the table never had as written`,
  `a name no column has any more is #REF! in the file after a deletion, whoever had it`;
  (`table-headers.test.ts`)
  `what names a deleted column of a table reads #REF!, in cells, in the table and in names`.
- **Several ranges with the mouse (2026-12-25).** A click or drag with Ctrl adds a range to the
  selection, on cells and on headers, and an argument to the formula being typed; so does one
  with Cmd, as on a Mac Ctrl+click opens the context menu
  (`patches/@univerjs%2Fsheets-ui@0.25.1.patch`,
  `patches/@univerjs%2Fsheets-formula-ui@0.25.1.patch`). Acceptance (E2E,
  `sheets-dialogs.nightly.spec.ts`):
  `Sheets Cmd adds a range with the mouse, on the grid and in a formula`. Cmd adds a picture, shape or
  chart to the selected ones too (`patches/@univerjs%2Fengine-render@0.25.1.patch`;
  `object-multi-select.test.ts`).
- **Formats of several ranges (2026-12-24).** The formulas of a conditional format are written
  for one cell, and the others count from it. In a file that is the corner of the box around
  all its ranges, also when it lies in none of them (`B3:C6 F1:G2`: B1), as in all rules
  Excel wrote in the corpus that tell (53; not opened in Excel); Univer takes the first cell of
  the topmost range. A rule in the grid says which cell its formula is written for, and has its
  ranges in the order topmost, then leftmost. One function writes the formula for the cell it is
  to count from (`packages/xlsx-gateway/src/glad/format-origin.ts`), and it is called at two
  places: where any rule enters Univer's model, be it from a file, the dialog, a paste, a fill,
  the format painter, Clear, moved cells or Undo (`apps/sheets/src/renderer/format-rules.ts`),
  and where a rule is written to the file. So the cells painted here are Excel's, also after the
  rule got or lost cells. A validation counts from the first cell of its first range, here and in
  the file: no workbook tells what Excel does. When another selection takes over its first range,
  its formulas are written for the first cell it keeps. Rules pasted into another sheet keep
  their order among themselves and their "Stop if true" (`comes to another sheet with its place
among the rules and its stop`). "Blank" and "Not blank" are Excel's own
  rules, for which a cell of spaces is blank. Acceptance
  (`apps/sheets/tests/format-rules.test.ts`): the cases of
  `a rule of several ranges, the topmost not the first` and `a rule that gets or loses cells`,
  `"blank" and "not blank" are Excel's own, for which spaces are blank`;
  (`packages/xlsx-gateway/tests/file-formats.test.ts`)
  `writes the formulas for the first cell a rule keeps`; (`apps/sheets/tests/cf-origin.test.ts`)
  `is saved as Excel wrote it, and as it was saved`,
  `a formula paints the cells it is true for and is saved unchanged beside a new rule`,
  `is saved for the cell Excel counts from when it is made here`; (E2E,
  `sheets-dialogs.nightly.spec.ts`)
  `Sheets a format made in the dialog for two ranges is saved for the cell Excel counts from`.
- **Rules among moved cells (2026-12-24).** Rows and columns inserted, deleted or dragged, moved
  blocks and cells inserted or deleted move the conditional formats and the validations by one
  function (`moveRule`), in the grid (`apps/sheets/src/renderer/line-moves.ts`) and in the file
  (`glad/move-sheet.ts`). A sort moves no rule. Rows a filter hides are not deleted with the rows
  around them, so their rules stay.
  - Every cell keeps what its rule reads, as a formula in the cell would. A rule stays one rule
    where that is one formula for all its cells. A rule that reads another row than its cell's own
    (`A5:A8` with `A4<>A5`) is split at an inserted or deleted row, as in Excel (described by its
    users; not opened in Excel): the cell below it reads the cell two rows up, or `#REF!`.
  - New cells inside a rule's ranges belong to it; a line inserted before its first one moves it.
    Acceptance (`apps/sheets/tests/format-lines.test.ts`, the grid compared with the file):
    `insert-rows changes the rules of the grid as those of the file` and its three neighbours,
    `any order of them, of dragged rows, moved blocks, Undo and Redo does too`,
    `rows a filter hides stay where they are deleted around, and a column goes once`,
    `dragged rows move the rules of their own sheet after rows were deleted on another`;
    (`apps/sheets/tests/format-rules.test.ts`) `a rule among inserted and deleted lines`;
    (`move-sheet.test.ts`) `a rule some of whose cells come to read differently`.
- **Rules of the file (2026-12-24).** A conditional format nobody edited stays the file's: a save
  leaves its XML and moves its references by `moveRule`; only new and edited rules are written from
  the grid. Two places decide it. `savedFormats` (`apps/sheets/src/renderer/format-rules.ts`)
  moves each rule as it came in by everything that moved cells since, as the grid did, and looks
  whether the grid has the result. `keepFileFormats` (`glad/file-formats.ts`) takes out of the
  file only the rules the grid showed and no longer has. Nothing is marked in the grid, so Undo, a
  second save and a copied, renamed or deleted sheet need nothing of their own.
  After a cut across sheets, if either sheet has edited rules, the save takes the grid's
  rules of that kind on both sheets. It omits the original of a transferred format so the
  cut cannot send it again (`table-paste.test.ts`,
  `a cut after a copy saves each part once and drops a format reading the old sheet`).
  - What the grid cannot show stays without a list of kinds: "contains" without its text, a data bar
    of the extension list that no rule names. The dialog does not name them, and "Clear rules"
    leaves them.
  - **Rules of the extension list alone (2027-01-01):** Excel writes a rule that reads another
    sheet, an icon set newer than 2007's (stars, triangles, boxes) and one with icons put together
    by hand only there. The engine reads each one no `cfRule` names (`glad/cf_extension.rs`), after
    the sheet's own, with the style it has beside it (`dxf`) and its `icons`; the save counts them
    in the same order. They are shown and listed in the dialog and by the CLI's and MCP's `read`, stay in
    the list when nobody edits them, and leave it when deleted; the last one takes the list along.
    An edited one becomes an ordinary rule, without the borders and number format of its style; an
    icon set Excel's 2007 form has no name for keeps what the file had and is named in the notice.
    Acceptance: Rust `a_format_of_the_extension_list_alone_comes_after_those_of_the_sheet`;
    Sheets (`format-extension.test.ts`)
    `is shown with the style it has beside it, and a set of icons with its own`,
    `stays as the file has it beside a new one and inserted rows`,
    `goes out of the list when it is deleted, and the last one takes the list along`,
    `is an ordinary one in its place once it is edited`.
  - A date rule ("last week", `timePeriod`) is shown by the formula Excel writes beside it, and the
    dialog has it as a formula; unedited it stays the file's
    (`a date rule is shown by its own formula and saved as it was`). Over more than 20,000 cells
    the grid's own date rule shows it, since a formula for each cell would slow the sheet
    (`a date rule over many cells is the grid’s own, which needs no formula for each`); edited, it
    is saved with Excel's formula for the period.
  - When the file's rules cannot be told apart for sure (the reader counted them otherwise), all of
    them stay.
  - An edited rule keeps the style of the file, with the borders and number format the grid does
    not show. One that only gets other cells (a paste, Clear, the format painter, cells inserted
    or deleted) stays the file's too, with its part in the extension list; the save writes the new
    ranges in both and its formulas for the first of them. The rule is known by its id in the
    grid, not by its ranges.
  - No conditional format stops a save. What cannot be written is named with its sheet and range
    in a notice, and everything else is saved: a rule Excel's format has no form for.
  - New rules keep their priority, criteria and colours (test:
    `conditional formats reopen with the same priority, criteria and colours`).
  - **A data bar is one rule in two elements (2026-12-26):** the `cfRule` and its part in the
    extension list (`x14:cfRule` with the same id), which holds the negative colour, the solid
    fill and the full width. Both are written in one place (`glad/data-bar.ts`): a new bar gets
    both; an edited one of the file changes in both, only in what the person changed, so its
    border, direction, axis, automatic limits and all else stay the file's. Where a move splits a
    rule in the file, `moveSheetParts` gives the second pair an id of its own; when the grid has
    that rule whole and it is edited or resized, the first pair stands for all. A bar that is
    deleted or becomes another kind of rule takes its part along, found by its id alone, whatever
    prefix or attributes that has (`file-formats.test.ts`, `a deleted data bar leaves the other
rules of its range, however its id is written`). Known limit: a bar pasted or
    moved to another sheet is a new one there, with what the grid knows of it; the border,
    direction and axis are Excel's own. On the same sheet,
    `both parts keep Excel settings when rows split an edited formula limit`. Acceptance
    (`apps/sheets/tests/format-file.test.ts`): the cases of
    `a data bar is one rule with its part in the extension list`; (`move-sheet.test.ts`)
    `a rule and its part in the extension list keep one id for the two, each time it is split`.
  - Known difference (`reopening switches text case and blank comparisons to Excel formulas`):
    the grid tests text case and skips blanks in a new numeric comparison. On reopening, Excel's
    formulas can match other letter cases and count a blank as zero. The panel then shows a formula.
  - The ends of a data bar's scale are computed once, when the file is
    opened: the grid keeps them when a row with the largest value goes. The file keeps "lowest",
    "highest" and "automatic" until a person changes that end; an edited bar without a part in
    the extension list is saved with the numbers.
  - The order is the grid's, a new rule first, in the CLI and MCP too; what the grid does not show
    keeps its place among the others, and of rules with the same number the first in the file is
    first. When that changes a number, all rules of the sheet are numbered from 1, as Excel does.
  - Written from the grid with the file's style, as the save does not know the move: rules moved by
    inserted or deleted cells or by a block that went to another sheet.
    Acceptance: (`packages/xlsx-gateway/tests/file-formats.test.ts`) the cases of
    `the rules of the file in a save`; (`apps/sheets/tests/format-file.test.ts`) the cases of
    `the rules of the file`; (`apps/sheets/tests/format-model.test.ts`, random edits of real
    workbooks) `edits of … keep every rule nobody touched and every colour`.
- **Moved references (2026-12-24).** A formula of the file belongs to the file. When cells
  move, a sheet or a name is renamed or a sheet goes, one function of ours says what a
  formula reads afterwards, for the grid, the save and the CLI
  (`packages/xlsx-gateway/src/glad/move-references.ts`). Univer computes, but its own two
  rewriters are not used: they read a formula through its lexer, and lose what that does
  not know (`Items['# Cost]`, `Jan:Mar!B2`, the markers of newer functions). Names follow rows and
  columns put in or taken out by it too: Univer leaves a name for whole lines (`$4:$4`) where it is
  when a line before them goes.
  - A reference keeps naming the cells it named. A range follows a block only when it lies
    wholly inside it, and shrinks when a part of it is deleted; one with nothing left is
    `#REF!`. A reference to cells that a moved block covers stays as it is, on the screen
    and in the file. A formula cut to another sheet keeps a name local to its source sheet
    by adding that sheet's qualifier (`Ledger!Rate`). Other references that stay put keep
    their spelling. Acceptance: `a formula cut to another sheet keeps its local name`,
    `a LET parameter hides a sheet name only after its value`.
  - A sheet may be deleted though formulas, rules or names of others read it: they read `#REF!`
    afterwards, as in Excel and as the grid shows. The save refuses only what would lose more than
    a reference: a chart or a PivotTable that has its data there. Acceptance
    (`apps/sheets/tests/xlsx-sheets.test.ts`):
    `leaves #REF! in formulas that read the sheet, and fails closed for a chart that does`,
    `leaves #REF! where a formula or a name reads a table of the sheet, and only there`;
    (`formula-cached-fallback.test.ts`)
    `keeps computed errors after a change on another sheet, its deletion, or one of a name`.
  - A sorted formula is read as a copy so many rows further, as Excel does; other formulas do
    not follow a sort.
  - A table that gets rows at its end moves no cell. The journal has it as an operation of its own,
    `grow` (the data before it and the rows added), so that grid, names, rules, charts, Undo and
    save read the same. Growths that follow each other are one operation in the save.
  - **In the file** the cell itself moves: its `<c>` with its own style, array range, rich
    text and marks (`cm`), whether by whole rows and columns, a sort, a block or cells
    inserted and deleted. The journal has the operation, in order across all sheets, and the
    cells the user wrote, never what the grid shows: a table's stripes are drawn as the
    cells' style and must not become it. After a sort or a row insertion or deletion they are drawn anew, including on later viewport loads: the
    stripes stay with the rows, a cell takes along only its own fill, font and borders
    (`table-stripe-sort.test.ts`: `keeps its stripes in place, while the fill of a cell goes along,
through Undo and Redo`, `alternates stripes after inserting and deleting rows through Undo and Redo`).
  - A block cut out of a sheet that is deleted later still comes from the opened file: the
    sheet is replayed and then left out. For a copy made in the session that is the sheet it
    was copied from.
  - Cells are sorted and moved only where the grid has all of them: on a sheet made here and on
    one fully loaded. So no sheet is made of a part of another: Copy Sheet waits until the
    workbook is loaded, and has every cell from the start; in a workbook too large to load it is
    refused, in the menu and to the assistant alike. Delete Sheet waits too, as Undo brings back
    the cells the grid had. Acceptance (`apps/sheets/tests/copy-sheet-live.test.ts`):
    `a sheet copied while the workbook loads has all its cells at once`,
    `a sheet deleted while the workbook loads comes back whole`;
    (`apps/sheets/tests/editor-ops-layout.test.ts`)
    `a sheet is copied, or deleted, once the workbook has loaded`,
    `a workbook too large to load keeps its sheets from being copied, and one made here not`;
    (`apps/sheets/tests/large-sort.test.ts`)
    `a sheet deleted before Load all comes back whole with Undo after it`.
    Acceptance (`apps/sheets/tests/formula-model.test.ts`):
    `a run of edits saves every formula and value where it belongs` (random runs against an
    oracle that shares no code with the app; `SEEDS` and `FROM` run more by hand),
    `edits in a striped table give no cell a style the file did not` (sort, move, fill and
    paste); and
    `packages/xlsx-gateway/tests/move-references.test.ts`.
- **Held values (2026-12-24).** A formula is held only where our engine does not compute it as
  Excel does and the file has a value for it; every other formula is computed. For a held one the
  grid has the value the file gave it and no formula, so Univer neither reads nor computes it,
  and what reads the cell reads that value. Held are arrays the engine cannot compute safely,
  external workbooks, functions the engine lacks or that depend on the locale, outside sources, a range
  from one whole table column to another (Table references below), formulas that would take too long,
  and what is not certain: holding too much is acceptable, a wrong value is not. An error Excel computed is a value too; `#NAME?` and an empty text are none. A workbook too
  large to compute here holds every formula.
  - A defined name can itself calculate a table total. Resolve names in sheet scope before
    workbook scope. The CLI writes out a name of constants, fixed cells (`Data!$B$1`) and totals of
    fixed ranges or table columns in its calculation copy, never in the file. A name with a range
    anywhere else (Excel calculates a name as an array), a relative cell, another function or
    another name is not computed, and `IFERROR` around it gives no value either; nor is a formula
    whose LET or LAMBDA gives such a name a meaning of its own (`namedFormulas`, for the calculation
    and for the list of the cells a formula reads). A named formula the
    engine cannot compute leaves no old result behind, as the data under it may have changed.
    Acceptance: `an edit computes named table totals and leaves no old result of other names`,
    `an edit computes names that calculate with constants, fixed cells and totals`, `a calculated
name is written out where it means the same in every cell` (`table-references.test.ts`).
  - A one-cell array such as `{=SUM(A1:A3*B1:B3)}` computes with all the operands when the
    result is known to be scalar and the operations on the ranges work element by element.
    The same sum without the array mark stays held. A whole row or column in an array stays held
    because the grid may omit empty cells. A save keeps the untouched array as the
    file wrote it, including its stored value. Acceptance (`apps/sheets/tests/formula-gate-live.test.ts`)
    `a one-cell array sums the products again when an operand changes`,
    `a one-cell array counts blanks below the grid`.
  - An array with a fixed area, such as `{=B2:B4*2}` in F1:F3, computes when its operations work
    element by element (`fixed-arrays.ts`). Its first cell gives every cell of the area its result:
    one row or column repeats over the area, what is over is cut off, and a place without a result
    is `#N/A`. What reads any cell of the area is computed after it. A row put into the area makes it
    longer. The other cells cannot be sorted apart, as before; a content written or moved into
    one stays, and the save then writes that array with its first cell only and the other results as
    values, once those of the last edit are there (at most 2 s). An
    array is fixed when its cell has no `cm` in the file (`arrayFixed` of the range read); with
    `cm` it is dynamic (next item). A function that gives an array (`MAKES_ARRAY` in
    `formula-cache.ts`: TRANSPOSE, MMULT, LINEST with one x, …) is computed where it stands alone
    or in another that takes an array whole. Acceptance
    (`apps/sheets/tests/fixed-arrays-live.test.ts`): `is calculated again with an edit, and so is
what reads any of its cells`, `repeats a column, cuts off what is over, and says #N/A where
nothing is`, `keeps its area in the saved file and is calculated when that is opened`,
    `grows with a row put into it`, `leaves a value the user writes into it, and the save has all as
shown`; (`apps/sheets/tests/file-spills-live.test.ts`) `with MMULT or LINEST follows an edit`.
  - A dynamic array of the file (2026-12-31), such as `FILTER`, `SORT`, `UNIQUE` or `SEQUENCE`, is
    held until the first edit. With the calculation that follows, one the engine computes as Excel
    does (the same question as for a fixed array) is handed to Univer as if Univer had spilled it
    (`file-spills.ts`): its results stay those of the file until what it reads changes, and then
    it takes more cells or fewer. A value written into its area gives `#SPILL!`, an Undo the
    results again. The save leaves its results to be calculated on opening once they changed. SORT,
    SORTBY and UNIQUE are our own (`formula-array-functions.ts`): they order and compare as Excel
    does. A formula that reads the cells a spill has left, or one blocked, is computed with it
    (`spill-reads.ts`); Univer cleared those cells only after the calculation.
    Still held, and named in the status bar: an array with whole columns as arguments, `LET`,
    `LAMBDA` or `INDIRECT`, one that reads another by `F5#`, `LINEST` with several columns of x,
    `TREND`, and `SORT`, `CHOOSECOLS` or `INDEX` with a list of positions. Known limit: a range
    divided by 0 gives one error for the array, not one for each cell. Size: at most 400 lines of
    source. Acceptance (`apps/sheets/tests/file-spills-live.test.ts`; each begins
    `a dynamic array of the file`):
    `follows an edit, as do formulas that read it, and comes back with Undo`,
    `takes more cells or fewer`, `keeps the results of the file while nothing it reads changes`,
    `is blocked by a value written into it, and is whole again with Undo`,
    `has 0 for an empty cell among its results`,
    `the file has as blocked is whole once nothing is in its way`,
    `is calculated before a save that follows the first edit at once`,
    `is right in the saved file when that is opened`,
    `moves and grows with rows put above and among what it reads`,
    `stays held, and is named, when the engine does not compute it as Excel does`.
  - One gate decides (`holdFormulas` in `univer-sync/lazy-window.ts`), for every cell that is read
    from the file. It asks the engine's own parser (`formula-parser.ts`): the tree Univer would run
    has a node for each function and name it does not know and each operator it misreads
    (`engineLacksFormula`), and the cost estimate reads the same tree (`formula-cost.ts`). An answer
    is kept until a name, a table, a sheet or a function comes, changes or goes. Until the engine
    has its own functions, every formula with a value is held.
  - Not certain, so held (2026-12-25):
    - a formula that is no array in the file and computes with a whole range on the way to a
      function that reads ranges: `SUM(B2:B5*2)`, `MAX(IF(A2:A5="c",B2:B5))`,
      `SUM(COUNTIF(r,r))`. Excel takes one cell of the range there, the engine all. A range that
      goes straight into such a function is computed (`SUM(B2:B5)`, `SUMIFS`, `INDEX`, `MATCH`), and
      so is what goes through `SUMPRODUCT`, `LOOKUP` and `AGGREGATE`, but not through an `IF` or
      `TRANSPOSE` in them. In `SUM(IF(A1,B2:B5,C2:C5))` and `SUM(CHOOSE(A1,B2:B5,C2:C5))`
      one cell chooses a whole range. Acceptance (`apps/sheets/tests/own-row.test.ts`)
      `SUM counts the whole range chosen by IF or CHOOSE with one selector cell`;
    - one that takes a range, for one cell, through a function not known to go cell by cell
      (`TREND`, `ROW(B2:B5)`, `HYPERLINK("x",B2:B5)`), or through a constant (`B2:B5*{1;2}`);
      `READS_RANGE`, `BY_CELL` and `BY_CELL_IN_A_CELL` (`formula-cache.ts`) have the known
      functions, and one that is in none of them makes a formula held, never wrong;
    - one whose result is a block, or whose ranges do not all cover the same rows, or the same
      columns (`B2:B5-C3:C6`, `B2:B5*C:C`);
    - a range between two references that name different sheets, or between a cell and an `OFFSET`
      with a size. `B2:INDEX(B:B,n)`, `B2:OFFSET(B2,n,0)` and `Jan!B2:Jan!B5` are computed
      (`IndexAsRangeEnd`: Univer did not see that a change of `n` changes the range). Acceptance
      (`apps/sheets/tests/range-ends.test.ts`):
      `a range that ends at INDEX or OFFSET follows what they read, typed and from a file`;
    - a sum over sheets (`SUM(Jan:Mar!B2)`): other cells when a sheet comes, goes or moves;
    - every one with `LAMBDA` in its text, as the engine can lose a variable in one, and every one
      with `INDIRECT`, whose text can name cells outside the loaded grid;
    - on a copied sheet, formulas from the file that name tables. The save names the copied
      tables, and until then the engine would read the source's. One without a value is `#VALUE!`.
  - The engine reads each formula anew every time (`wrapTreeBuilder` in `formula-lexer-fix.ts`).
    Univer stores the tree of a text, but parsing a `LET` or `LAMBDA` changes its tree, so a tree
    that was parsed before computes another value.
  - Every formula is read and run in a guard of its own (`formula-guard.ts`): Univer ends the
    calculation of the whole workbook at the first one that throws. A formula of the file that
    throws, or is too deep for the browser's stack, is held to the value the file has for it,
    also when it was computed here before, until the engine gets through it; one typed here, or without a value, is `#VALUE!` on the screen and has no value in
    the file.
  - Defined names are computed (`=B2*TaxRate`), by what they stand for: a name is held only if its
    definition is, or if Univer cannot have it: a name defined in more than one
    scope, one that reads the sheet of its cell (`!A1`), one of another workbook.
    A formula that reads an ambiguous name keeps its file value even after a sheet is deleted.
    Univer puts the definition in the place of the name as
    text; `formula-lexer-fix.ts` finds the names it misses (`Rate * 2`, `-Rate`, and `Price`,
    `Year` or `Count`, which are functions only before a parenthesis) and puts a definition with
    an operator in parentheses (`Total*2`).
  - The formula bar, Show Formulas, a copy, a fill and the assistant's reads and edits get the
    formula from the file, by the cell's place there (`file-cells.ts`), as it reads after all
    that moved (`held-formulas.ts`). A copy is an ordinary formula; of an array's results the
    values are copied.
  - A range with results of such an array is not sorted, as in Excel; the status bar says so.
  - The mark is on the cell (`custom.held`, `apps/sheets/src/renderer/held-cells.ts`) and goes
    where the whole cell goes: a move, a sort, a copied sheet, an Undo. Any other write of a
    content ends it. So a held formula that is typed or pasted again is computed, and one that is
    only confirmed (F2, Enter) is when the engine can by now. An array that is only confirmed stays held. An Undo that brings such a cell back takes what the user wrote there out
    of the journal, so the file's formula stays; a formula an Undo brings back as the file has
    it is no edit either.
  - A name, a table or a function that comes ends it too (decision 2026-12-31, `held-release.ts`):
    with the calculation that follows, the held formulas that name it, themselves or through a
    defined name, are asked about again, and those the engine can compute by now are computed; no
    other held formula is asked. They stay the file's formulas, no edit of the user. When the name
    goes, as with an Undo, they are held to the value of the file again. A fixed array of several
    cells stays held. Acceptance (`apps/sheets/tests/held-release-live.test.ts`): `is computed when its name
comes, alone or through another name`, `is held again to the value
of the file when the name goes with an Undo`, `is computed when its table comes`, `is computed when
its function comes`.
  - An edit may change what a held formula reads. Its value stays, on the screen and in the file:
    we have no other, and the saved file asks Excel to calculate everything when it opens it
    (`fullCalcOnLoad`). After the first edit of a workbook with such values the status bar says
    so once, with the places of the first ten (`appHeldValues`), and again when one more is held
    because it threw. Sort, Remove Duplicates and the assistant's Convert to Values take such
    values as they are; after an edit the status bar, or the answer to the assistant, names those
    in the range (`apps/sheets/tests/held-range-ops.test.ts`).
  - A save sends where the held cells stand, and they keep their `<v>`; an array keeps its
    `ref` and its results. With a value written among them a spill does not: Excel finds
    it blocked. A fixed array then keeps its formula and results with its first cell as its
    `ref`, as Excel would take the written value for one of its results and replace it. In a workbook too
    large to compute nothing is sent: an edit may have changed any of the values.
    When the row or column of an array's first cell is deleted, the grid still shows the other
    results, and they stay in the file as plain values, as shown.
    A formula without a value is computed when the file is opened here, and what Univer cannot
    compute shows its error.
  - The size of a row or column is no edit: on the screen every value stays, one the engine has an
    error for too (`formula-cached-fallback.ts`), and so it is in the saved file. Hiding is none
    on the screen either; a save then leaves computed formulas to be calculated on opening, as
    `SUBTOTAL` reads which rows are hidden. A `#NAME?` where the file had a value is a name the
    workbook has no longer.
  - Typing, pasting (including plain text) or filling over an array's first cell clears its held
    results so a new formula can spill. A value the user wrote in the way stays. Undo and Fill
    Formatting Only restore the held array.
    Acceptance (`apps/sheets/tests/held-values-live.test.ts`; each begins
    `formulas held to the value of the file`):
    `keep it in the saved file, where the others lose theirs, and show it when opened again`,
    `are the file's again when what was typed over them is undone`,
    `keep it when an edit changes what they read, and the status bar says so once`,
    `name their current places after a sheet rename and a row insertion`,
    `stay, as all others do, when a row or column is resized or hidden, and when a name goes`,
    `are asked about anew when they are entered again, and end under another content`,
    `are saved without a pause, however many they are and however many rows came between`,
    `go with their cells to another sheet, down with a sort and past a new row`,
    `are not those with a name: one typed here has its value when the saved file is opened`,
    `are copied as formulas, and the copies are not held`,
    `of an array give way to a new formula in its first cell and return on Undo`,
    `of an array give way to a paste over its first cell`,
    `of an array give way to plain text over its first cell`,
    `of an array return after Fill Formatting Only and Redo`,
    `of an array end where a value stands in its way, as Excel then finds it blocked`,
    `of a fixed array reopen as shown after a paste outside its first cell`,
    `of an array reopen as shown after the row of its first cell is deleted`,
    `are formulas to the assistant and to who replaces a text`,
    `of a copied sheet are those of its source`,
    `of an array are not sorted apart`;
    (`packages/xlsx-gateway/tests/formula-results.test.ts`)
    `leaves a held formula its value, and a held array its results and extent`,
    `keeps the results of a held array without its first cell`;
    (`apps/sheets/tests/formula-gate-live.test.ts`, `a formula that throws`)
    `stops no other: held to the value of the file, or an error without one`,
    `has the value of the file again, also after it was computed here`,
    `is one too deep for the stack`;
    (the same file)
    `a formula over whole columns of a sheet is right after the sheet is renamed`,
    `LET and LAMBDA are right at every step, from the file and typed`,
    `a sum over sheets keeps its value, whatever sheet comes between`,
    `a formula of a copied sheet that names a table keeps its value, and says so`;
    (`apps/sheets/tests/formula-differential.test.ts`)
    `formulas have the values of plain Univer, or those worked out by hand, or are held`,
    `every function has the value of plain Univer for the example of its description`,
    `a SORT leaves the range it sorts as it is for the other formulas` (Univer sorts in place the
    rows that all formulas with the same range read);
    (`apps/sheets/tests/unsupported-function-cache.test.ts`)
    `answers anew when a name or a function comes`,
    `keeps every value until the engine has its own functions, and asks again then`;
    (`apps/sheets/tests/formula-cost.test.ts`, `holdFormulas`)
    `holds only over-budget formulas, keeping their values, styles and extents`;
    (E2E, `e2e/web/sheets-formulas.spec.ts`)
    `a formula 2,500 levels deep is computed, and a deeper one stops no other`.
- **Table references (2026-12-24).** The cell, the formula bar and the file have the text a person
  reads (`=SUM(Items[Cost])`); the engine gets the cells it stands for now
  (`=SUM(Stock!$B$2:$B$4)`, `table-references.ts`, `wrapTreeBuilder` in `formula-lexer-fix.ts`),
  so a change of a cost is a change of what the formula reads, and its value is right at every
  step.
  - Where a table and its columns stand follows from the file and the operations of the journal,
    and for a table made here from the journal; it is read anew before every calculation, and the
    formulas that name a table that changed are read anew with it. A table goes along when it is
    dragged whole. A deleted column, or the table's deleted sheet, is `#REF!` until an Undo.
  - `[#All]`, `[#Data]`, `[#Headers]`, `[#Totals]`, `[#This Row]` and `@`, columns and column
    ranges are read. `[#This Row]` becomes the engine's own reference to a row, of a table as
    wide as the sheet, as the engine alone knows the row it computes for; in a row above or below
    the table's data it is `#VALUE!`.
  - The text an `INDIRECT` gets is read the same way (`INDIRECT("Items[Cost]")`), but for
    `[#This Row]`; a formula of the file with an `INDIRECT` stays held.
  - A table's name alone is its data (`ROWS(Items)`), also in a defined name and in the headless engine. A variable
    of a `LET` or `LAMBDA` or a defined name goes before the table of that name.
  - A column without its table (`[@Cost]`, `SUM([Cost])`) is read in the table's own cells alone,
    where XlsxWriter writes its totals so (`SUBTOTAL(109,[Qty])`): the grid and CLI name the table for
    calculation only (`packages/cli/tests/xlsx-file-objects.test.ts`: `sheet read computes a total and its dependent without naming the table on disk`). A new reference typed inside a
    table gets the table's name. Elsewhere, including inside a copy of a file table named only at
    save time, the formula is entered as text, so that nothing typed is lost, and a message says so;
    the assistant is told the same. The CLI and MCP refuse such formulas as input and ask for the name
    (`packages/cli/tests/formula-syntax.test.ts`).
  - After a header is renamed on the screen, both the file's name of the column and the new one
    are understood; the formulas go on showing the old one until the file is opened again (Table
    headers below).
  - `[@Cost]` as a person types it is stored as `[[#This Row],[Cost]]`, the only form a file
    may have.
  - A range from one cell of a table to another is read
    (`SUM(Items[[#Headers],[Cost]]:Items[[#This Row],[Cost]])`, a running total): Univer joins no
    row to a cell, so an end in `[#This Row]` becomes `INDEX(column,ROW()-n)`. Univer cannot join that
    either in a table with one row: a formula of the file is held to its value while the table has
    one. Not computed is one
    between references of several cells (`Items[a]:Items[b]`, which Excel writes
    `Items[[a]:[b]]`); one of the file is held, one typed here shows an error and is right in
    Excel.
    On a copied sheet, formulas that name tables created in this session follow the copy's
    edits immediately, including after Undo and Redo.
    Acceptance (`apps/sheets/tests/table-references.test.ts`; each begins `table references`):
    `and names spelled like a function are computed at every step, and keep their text`,
    `of one row read the row of their formula, also after rows and columns were added`,
    `make a running total, from the file and typed, from the header or down to the totals`,
    `leave a running total of the file its value while its table has one row, and compute it again after`,
    `may be a table alone, or a column alone inside of the table`,
    `make a total of the column alone in the totals row, typed and from the file`,
    `without a table are text outside one and on a copied sheet, and a defined name goes before a table`,
    `follow a renamed column, a renamed sheet and a table dragged whole`,
    `in the text of an INDIRECT are read, and follow the table`,
    `to a deleted sheet or column are #REF!, on the screen and in the file, until an Undo`,
    `to a table made here and deleted by the assistant are #REF! in the file, its name alone too`,
    `to a table made here and deleted with its rows are #REF! in the file, its name alone too`,
    `to a column deleted on a copied sheet are #REF! in the file`,
    `of a workbook calculated by hand wait for Calculate Now`,
    `on a copied sheet follow its own table after Redo`,
    `to a table made here are computed, in a workbook without a name too`;
    (`packages/xlsx-gateway/tests/table-references.test.ts`)
    `are found with their brackets and apostrophes, and nothing else is`,
    `ask for parts and columns`,
    `get the name of the table they stand in, and another workbook does not`,
    `are stored without the @ a person writes`.
- **Circular formulas (2026-12-31).** A formula whose result needs its own value, itself or through
  others, is 0, as in Excel without iterative calculation, and what reads it is calculated from
  that 0: the same after an edit, Undo, Redo and opening again, in the grid
  (`circular-formulas.ts`) and in the headless engine (`Model::evaluate_cell`). What counts is
  what the result needs, not what the formula names: `=IF(A1=1,0,D1)` breaks the circle while A1
  is 1, and `=ROWS(A1:A5)` in A1 is 5. The grid tries each formula of a circle with its unknown
  cells empty, an error and a number (72519, as `IFERROR(A1,0)` makes 0 of the others); one that
  always gives the same has that result. A workbook that Excel
  calculates iteratively (`calcPr/@iterate`) is not covered: the grid runs each formula once, as
  before, and the headless engine leaves the file's values. Known limits: a formula of a seeming circle that
  uses `RAND` differs at each try and so is 0; a formula that reads its own spill
  (`=SEQUENCE(2)+A2` in A1) is not found; the headless engine calls circular only what it met on
  the way, so where an error ends `SUM` early, a cell after it may count from the 0. Nothing says that a formula is
  circular: Error Checking lists error values, which 0 is not. Acceptance
  (`apps/sheets/tests/circular-formulas.test.ts`):
  `a circular formula is 0 and what reads it is calculated from 0, whatever is edited, undone or redone`,
  `a formula that only seems circular has its result`,
  `a sheet without a circle is never searched for one` (Univer's walk that orders the formulas notes
  one that it meets again on the way from itself: the patch of `@univerjs/engine-formula`),
  `a workbook that Excel iterates is calculated as before`; (`packages/cli/tests/xlsx-engine-gaps.test.ts`)
  `a circular formula is 0 and what reads it counts from 0`; (`test_circular_references.rs`)
  `every_cell_of_a_cycle_is_0_and_its_readers_count_from_0`.
- **Own row (2026-12-24).** Excel stores a formula it computes as an array with an array range or a
  mark (`cm`); any other formula of a file has one result, and Excel takes of a column the cell in
  the formula's row, of a row the cell in its column (`=Price*2` with `Price` for a column), and
  outside of them answers `#VALUE!`. The grid computes a dynamic array and would write the results
  over the cells below. So for a formula as the file has it (`isOrdinaryFormula`) the cell gets
  the one result (`formula-null-result.ts`): where the results are a single column or row, and
  all the ranges the formula read cover the same rows or columns. In every other case it is held
  (Held values above). A formula typed, copied or
  filled here is a new one and spills, as in Excel. Acceptance (`apps/sheets/tests/own-row.test.ts`):
  `a formula the file has for one cell takes of a range the cell in its own row or column, an array all of them`,
  `is held where the ranges cover different rows, or a function takes them in its own way`.
- **Numbers in Text cells (2026-12-25).** The type of a value decides, not the format of its cell: a
  value the file stores as a number is a number in every formula, sort and filter, also where the
  cell has the format Text, and a number that gets the format Text stays one until it is typed
  again. A text stays a text, and so does what is typed into a Text cell. Univer decides by the
  format in two places: the load gives each number its type (`constantCell`), and the engine reads
  by the type (`formula-null-result.ts`). The cell looks as before. Acceptance
  (`apps/sheets/tests/text-format-numbers.test.ts`):
  `a number of the file in a Text cell counts as a number, on opening and after an edit`,
  `a value typed into a Text cell is a text, a number that gets the format stays a number`,
  `a number in a Text cell is sorted, filtered and copied as one`. So a text `100` is not equal to
  the number 100 for `=`, `<>`, `<` and `MATCH`, and is for `COUNTIF`. Univer's cache of compared
  columns has one key for both; `criteria-compare-cache.ts` compares again where such a text is involved.
  Acceptance (`apps/sheets/tests/text-number-compare.test.ts`):
  `a text that looks like a number equals no number, at the third comparison as at the first`.
  For `<`, `>`, `<=`, `>=` and `<>` that cache compares every different value of the column, so
  fewer cells than it holds values are compared directly: a column of `=IF(A1>5,…)` stays in step
  with its length. Acceptance (`apps/sheets/tests/criteria-compare-cache.test.ts`):
  `compares one cell without reading every value its column was compared by`.
- **Errors in comparisons (2027-01-01).** A comparison with a cell that holds an error gives that
  error, of two errors the left one, as in Excel and in the headless engine, however many
  formulas compare the cell. Univer's cache of compared columns keeps every text in lower case, and
  `#value!` was a text to it, greater than any number: the first `=D1>5` said the error, the next
  one TRUE. It also leaves out the rows that are not equal, which `ISERROR` or `--` then read as
  `#VALUE!`. `criteria-compare-cache.ts` puts both right. The criterion `"<>#N/A"` counts every
  cell but those with `#N/A` (a patch of `@univerjs/engine-formula`). Acceptance
  (`apps/sheets/tests/error-comparisons.test.ts`):
  `every formula that compares a cell with an error says the error, not only the first`,
  `a range with errors is compared and counted alike each time`.
- **Rows inserted above many formulas (2026-12-26).** Every formula that moves leaves Univer's index of
  references and comes back. To take one out, Univer lists everything that overlaps its range, so
  10,000 lookups in one table cost 100 million steps. `bulk-reference-removal.ts` keeps the removals
  until the index is next read or added to; from 100 on they go in one pass. The cells calculated
  and their values stay the same. Acceptance (`apps/sheets/tests/bulk-reference-removal.test.ts`):
  `finds the readers of every cell that a removal one by one leaves`,
  `takes many formulas over one table out without a search for each`,
  `calculates the same cells to the same values after inserts, deletes, moves, Undo and Redo`.
- **Logical values compared (2026-12-25).** A logical value differs from every number and text and is
  more than both (`TRUE<>0` is true; Univer said false for `<>`). Acceptance
  (`apps/sheets/tests/text-number-compare.test.ts`):
  `a logical value differs from every number and text, and is more than both`.
- **Empty texts (2026-12-25).** The result `""` of a formula, computed or held, is a text: not equal
  to 0 and more than any number, `COUNTA` counts it, and `+1` on it is `#VALUE!`. An empty cell,
  also one the user emptied, equals 0 and `""`. An empty shared string or inline text in the file
  counts as text too. The load uses Univer's `FORCE_STRING` type for it and the editor clears an
  erased value to null. Acceptance
  (`apps/sheets/tests/empty-text.test.ts`):
  `the result "" of a formula is a text, and an empty cell equals 0 and ""`,
  `a held formula with the value "" is a text for the others`,
  `a shared empty string counts until the cell is emptied`.
  In `COUNTIF` and its family (2026-12-25) such a `""` is some content for the criterion `"<>"` and a
  text for `"*"`; as the test of `IF` it is `#VALUE!`, like every text but TRUE and FALSE. The
  criterion `"="` is met only by a cell without a content, `""` by both. An exact `VLOOKUP` or
  `HLOOKUP` of an empty cell looks for 0, and finds neither an empty cell nor a `""`; an empty cell
  as the result of one is 0. The headless engine agrees (`vendor/ironcalc_base`,
  `test_gladoffice_functions.rs`), and counts a text or logical value written into `SUM`, `PRODUCT`,
  `MIN` or `MAX` as a constant, a comparison or a join, or given by a function (`SUM("3",5)` and
  `SUM(LEFT("3",1),5)` are 8). Left: it skips one given by `IF`, `IFERROR`, `INDEX` and the others that
  can give a cell. In both engines `SUM`, `AVERAGE`, `MAX`, `MIN`, `COUNT` and `PRODUCT` count a
  direct logical argument (including a scalar comparison) as 1 or 0 and ignore logical cells.
  Acceptance: `aggregates count comparisons and skip logical cells`.
- **Table headers.** A table's header cell and its column's name are one text in the file, or
  Excel repairs it. A save that writes a header cell (the editor, the CLI and MCP alike, also
  for a table made in the same session) renames the `tableColumn` and every structured
  reference to it (`Sales[Old]`, `Sales[[#This Row],[Old]]`) in cell formulas, calculated
  columns and defined names. In the table’s own cells, calculated columns and totals, an existing
  reference without a table name follows the same rename or deletion and stays unqualified on rename.
  A cut, sort, copy or fill that takes a formula outside its table, even into another table,
  writes the original table's name before its column references. Inside the same table the
  references keep their form. Acceptance (`table-headers.test.ts`, `xlsx-file-objects.test.ts`)
  `a cut or sort names the original table only when the formula leaves it`,
  `sheet apply names the source table on copy, fill and move outside it`.
  As in Excel, a header is always text, unique and never empty: a
  number or date becomes the text the cell shows, a duplicate gets a
  number (`Amount2`), an emptied one the first free `ColumnN`; the save writes that text into
  the cell too. Where a block of cells was dragged on the sheet, a name that still stands over a
  column of the table keeps its formulas. A table made in the same session has its names checked
  against its header cells in every save, as a header may have been dragged away before the save
  lays the table. This includes a copied sheet even when no cells were edited on it
  (`a table made on a copied sheet takes its headers from the copy without a cell edit`,
  `table-headers.test.ts`). Acceptance (`table-lines.test.ts`:
  `a header of a table made in this session dragged away, in one save with an inserted row`).
  A line break is `_x000a_` in the column's name. The headless engine matches Excel's
  `_x000A_` and `_x000D_` escapes, CR LF, CR and LF in a title or reference, including a
  break quoted with an apostrophe in a reference. A save keeps the formula's spelling
  (`multiline_table_column`, `multiline_table_total_after_edit`,
  `sheet apply keeps a multiline total for header %j and reference %j`). A
  table without a header row (`headerRowCount="0"`) keeps its names, and so does a column whose
  header is a formula: a save does not know results. The assistant reports the names the save
  will write (`the assistant reads retyped table headers as saved`). On the screen the formulas go on naming the
  column as it was until the file is opened again; they calculate the same. Acceptance
  (`table-headers.test.ts`):
  `a renamed header renames the table column and every formula that names it`,
  `unqualified references follow a renamed header only inside their table`,
  `unqualified references to a deleted column become #REF! only inside their table`,
  `two headers that change places keep each formula on its own column`,
  `a header dragged over another keeps the formulas that name it, and the lost one is renamed`,
  `an emptied header gets a ColumnN name, a duplicate one a number, as in Excel`,
  `a number or a date as header becomes the text the cell shows`,
  `a formula as header stays, with the column name it had`,
  `a large sheet that names the column refuses the save instead of keeping the lost name`,
  `a line break is written in the column name as Excel writes it`,
  `a table with a hidden header row, and an edit below the header, keep the names`,
  `a header typed after the table was made in the same session names its column`. The file has no
  formula on such a table, so a name means the header that has it now, on the screen and in the
  save (`a formula means the header that has the name now`); in a table of the file it means the
  column that had it when the file was opened, in a new formula too;
  (`table-drag.test.ts`, with rows or columns inserted in the same save)
  `takes a header of a column inserted before, in formulas and names too`.
- **Typing while the file loads (2026-12-30).** A cell whose content is on screen takes typing at
  once, also while the rest of the workbook still loads; a cell the file may still bring content for
  refuses the edit and the status bar says so. What the file brings while a cell is being edited
  never touches the open editor. Before, the first rows did not count as loaded until their whole
  sheet was, so in the moment after an opening the first key was refused and the next ones entered
  alone (`42` became `2`), and rows written a second time, or a window scrolled away and back, reset
  what was typed. Acceptance (`apps/sheets/tests/typing-while-loading.test.ts`):
  `a cell on screen can be edited before the whole workbook is loaded, one still to come cannot`,
  `the file arriving leaves an open cell editor as it is; another write still refreshes it`; E2E
  (`sheets-csv-save.spec.ts`) `a key pressed the moment a file opens is in the cell`.
- **Formula bar focus.** A cell edited in the formula bar keeps the focus there: the keys
  typed next edit the formula where the caret is, and only the formula bar shows function
  help. Univer's in-cell editor, open beside it, took the focus in three ways (CI,
  2026-12-20): it refreshed itself from the cell when a recalculation wrote the cell's
  result during the edit, resetting its text, putting the caret at its start and taking
  the focus, so the next keys landed before the `=`; the cell editor container and the
  cell's formula editor refocused it on the frames after it opened, so a quick click or
  tap gave it the keys; and its function help followed any refresh of its selection, so
  two help popups showed. `patches/@univerjs%2Fsheets-ui@0.25.1.patch` skips that refresh
  for recalculation results while the editor is open and the container's retries while
  the formula bar has the focus; every other write to the cell (the assistant, a
  connected agent, a move) still refreshes the open editor, so ending the edit keeps it.
  `patches/@univerjs%2Fsheets-formula-ui@0.25.1.patch` skips the formula editor's retries
  then and shows function help only for the editor with the focus. Acceptance (E2E,
  `sheets-formulas.spec.ts`):
  `a recalculation keeps the caret and the help of a formula edited in the formula bar`,
  `an outside write to the cell being edited is kept when the edit ends`,
  `an existing formula opens help from the formula bar after language changes`.
- **Text committed in one step (2026-12-25).** Text an input method commits is in the cell once,
  where the caret is, and what is typed next follows it, also when the whole composition
  happens inside one script's task (Playwright gives Firefox a `£` this way, and `£5.50` became
  `5.50££`). Univer noted the text only after a wait. In Firefox one Undo now takes the
  composition back; before, the input event Firefox sends after a composition's end was a step of
  its own, so the first Undo did nothing. Redo of a composed word leaves the caret after it. All are in
  `patches/@univerjs%2Fdocs-ui@0.25.1.patch` (`cell-composition.test.ts`; E2E,
  `sheets-region.spec.ts`: `money, brackets and hours over 24 typed in Britain`, in Firefox).
- **Names spelled like a function (2026-12-25).** A defined name may be spelled like a function or a
  sheet (`Rate`, `Stock`), as in Excel, from Name Manager, the Name Box, Create from Selection, the
  assistant and a file: `=Rate*4` reads the name, `RATE(…)` is the function. Univer's check of a new
  name refused them (`patches/@univerjs%2Fsheets@0.25.1.patch`). A cell address (`LOG10`), TRUE and
  FALSE stay refused. Acceptance (`apps/sheets/tests/names-like-functions.test.ts`):
  `Name Manager takes a name spelled like a function or a sheet, and formulas tell the two apart`;
  (E2E, `e2e/web/sheets-formulas.spec.ts`) `the Name Box takes a name spelled like a function`.
- **A name keeps its comment.** A save with changed names writes each name of the same spelling and
  scope with the attributes the file gave it, and an Update in Name Manager that changes nothing
  changes nothing. Acceptance: `keeps a name's comment and other attributes, also with a new reference`
  (`xlsx-defined-names.test.ts`), `an Update that changes nothing leaves the workbook as it was`
  (`dialog-results-file.test.ts`).
- **Function suggestions.** The list shown while a function name is typed takes Tab, the
  arrows and, for a row they chose, Enter from the moment it shows. Univer listened
  only after the browser had drawn it, so on a slow computer Tab entered `=SUM` as it stood (#NAME?) and moved to the next
  cell; the same patch closes that gap (2026-12-22; E2E, `sheets-formulas.spec.ts`:
  `Tab accepts a function from the moment the list shows it`). The list follows the text
  300 ms after the last key. It takes keys only while the formula and the caret are still
  the ones it was made for; otherwise each key does what it does without a list. Before, after
  `=A` and a pause, `1` and Enter put a function in place of `A1` (2026-12-22; `Enter and Tab
leave a formula typed on past its suggestions as it is`).
  Until the list has followed the last key, Tab after a typed function name puts in the first
  row the list would show for it (`function-completion.ts`), as Excel does; before, `=SUM` and a
  quick Tab gave #NAME?. A constant (`TRUE`), a name the workbook defines and a reference stay
  as typed, and after Escape Tab enters the text (2026-12-23; `Tab completes
the function just typed, before the list has followed the last key`).
  Enter enters the formula and moves on, also while the list shows, as in Excel: it accepts a
  row only when the up or down arrow has chosen one in that list (down, then up, chooses the
  first). Before, `=TRUE`, a pause and Enter gave `=TRUE(`, and a defined name `Price` the
  function PRICE. Tab accepts the first row, or the one chosen; a click accepts its row;
  Escape closes the list and keeps the text; the list stays closed until the formula or the
  caret changes (Shift+Enter or the end of a composition just before opened it again). A new list starts at
  its first row again (2026-12-23; `Enter enters the formula while the suggestions show, unless the arrows chose
one`; `Suggestions in the formula bar, by mouse and during an IME composition`). A formula field
  of a data validation or conditional formatting rule has nothing to enter: there Enter takes the
  first row too (2026-12-24; `Enter accepts the first suggestion in a rule's formula field`). An
  accepted function's caret stands between its brackets at once, in every formula field: before, it
  came 30 ms later, and keys typed right away landed inside the name (`=SU1,2)BTOTAL(`; same test). The 300 ms
  stay: until the list shows, Tab keeps `=TRUE` or a defined name as typed, and with the list
  it accepts the first row, so a faster list would change those quick entries.
- **Menus from the keyboard.** Shift+F10 or the Menu key in the grid opens the menu a right click
  on the active cell opens, beside that cell (at the grid's edge when the cell is scrolled away):
  whole rows give the row menu, whole columns the column menu, and the selection stays. While a
  cell is edited the keys stay the browser's. On a sheet tab they open the tab's menu. In both
  menus ↑ and ↓ go round the rows, Home and End to the first and last, letters to the next row
  that starts with them (`letterSearch`, shared with Docs; as typed, or by the key's Latin place),
  → or Enter opens a submenu, ← or Escape closes it alone, and Escape or Tab closes the menu. A
  row with a count box has the focus in the box: digits change the count and Enter runs the row.
  The focus goes back to the grid, or to the tab after the tab menu, its commands with their
  dialogs, and a new name (to the grid when the sheet was deleted or hidden). A menu opened by the
  pointer takes the keys from the first ↓ or ↑. Keys pressed before a menu is drawn are dropped,
  and Univer's own shortcuts are off until then: they moved the selection, and the menu then acted
  on another cell. The menus have the roles of accessibility.md (Names, roles and states), set by
  the `@univerjs/ui` patch, a count box is named by the words around it, and a closed menu is
  hidden. Shift+F6 in the grid goes to the selected sheet's tab, as Tab there moves to the next
  cell; ← and → switch sheets, Escape goes back to the grid, as it does from the File button and the
  row it is in (`Escape on the File button goes back to the grid, with its menu open to the button`,
  `keyboard-focus.test.ts`), F6 goes on to the top bar and Shift+F6 to the status bar, and from a cell being edited too (accessibility.md, No trap). The menus are Univer's,
  which opens them for a pointer only: `apps/sheets/src/renderer/univer-menu-keys.ts` moves the
  focus, with the shared `menuRowsKey` (`@gladoffice/ui/svelte/menu`), opens a submenu with a
  click on its row, and closes it as the pointer leaving it does. Acceptance
  (`apps/sheets/tests/univer-menu-keys.test.ts`):
  `Sheets grid opens the active cell menu by Shift+F10 and the Menu key, and Escape goes back`,
  `Sheets menu keys: arrows go round, Home and End, letters in any script, no disabled row`,
  `Sheets submenu: → opens it on its count box, which keeps the digits, and ← closes it alone`,
  `keys pressed before a Sheets menu is drawn reach neither the grid nor a row`,
  `a Sheets menu opened by the pointer takes the keys from the first arrow`,
  `Sheets tab menu: Escape, a command and a new name leave the focus on the tab`,
  `Shift+F6 goes from the Sheets grid to the sheet tabs and leaves the next one to the shell, and Escape back`; E2E
  (`sheets-menu-keys.spec.ts`): `Sheets cell menu from the keyboard: letters, a submenu, a
count and Escape`, `Sheets cell menu: keys pressed at once stay off the grid, and → leaves a submenu
the pointer opened`, `Sheets row and column menus open from the keyboard for whole rows and
columns`, `Sheets tabs from the keyboard: Shift+F6 reaches them, their menu renames and deletes`.
- **Language and theme.** The chrome reads the language from its store; the island
  runtime's `gladoffice-lang-changed` event updates it in the same frame as the React
  dictionaries. Colours come from the tokens, so the theme switch needs no code.
  Background workbook initialization and selection updates must not take focus from
  shell controls or another tab, nor from a control of the ribbon or status bar that the
  keyboard moved it to: a new sheet's first selection, set up to a third of a second after
  the sheet could be used, took it from File, and the next Enter went to the cell
  (2026-12-23; `editor-focus-guard.test.ts`: `Sheets cell focus leaves a control of the
chrome the focus that the keyboard moved there`, `Sheets cell focus leaves a ribbon tab the focus
that an arrow key moved there`; E2E, `a11y-keyboard.spec.ts`: `sheets:
Escape closes the File menu and the focus returns to File`). Explicitly returning to the grid still permits
  normal cell editing. A focused grid takes typing at once, also right after its file opened
  (E2E: `text typed right after the frame was inert reaches the cell`).
  AI controls keep the `gladoffice-ai` class that hides them until a provider is
  configured. A folded group whose controls are all AI (Review's Language, with its
  Translate menu) folds into a "group ▾" button that carries `gladoffice-ai` too, so a
  phone without a provider shows no empty AI group.
- **AI (owner decision, 2026-11-30).** Home has no AI group: the AI panel opens from the
  shell's AI button (shell.md, Header), and its suggested-prompt chips carry AI Check and
  AI Analyze, with the prompts the ribbon buttons sent (`sheets.check`, `sheets.analyze`;
  shell.md, Agent dock). Translate (Review) and Ask AI on a selection stay where they are
  and show the AI mark (ai.md, AI mark). Acceptance (`apps/sheets/tests/ribbon-home-ai.test.ts`):
  `Home has no AI group: the panel opens from the shell and its chips carry Check and
Analyze`; (`apps/web/tests/components/agent-dock.test.ts`) `the sheets dock chips are the
whole-document actions and send the prompts the ribbon sent`.
  Acceptance: `a folded group of AI controls is hidden until a provider is configured`,
  `sheets at phone width shows no AI group until a provider is configured` (E2E).
- **Narrow windows.** Groups that do not fit fold from the right into a "group ▾"
  button that opens the whole group below it, as in Excel; the band never scrolls a
  command out of reach. The open group keeps 8px inside the window: it moves left
  as far as the window's left edge, and a group wider than the window wraps onto more
  rows. Before folding, large buttons drop their labels. Acceptance: `a folded group wider
than the window clamps to the left edge without an effect loop`. A new workbook (and a new deck) starts clean.
  On a phone a dialog card fits the window: below its 420px floor it takes the window's
  width less 8px each side, and a tab row that does not fit wraps (Format Cells: Number,
  Alignment, Font, Border, Fill, Protection) instead of pushing the buttons past the
  edge. Acceptance: the Sheets half of `shell notices never cover an editor dialog`
  (shell.md, Notices).
  A card taller than its window (a landscape phone, or a small phone with notices)
  is capped at the window's height less 8px top and bottom and scrolls inside, so its
  buttons stay reachable. The dropdowns and colour panels a dialog opens are fixed and
  anchored to their trigger, so the scrolling card never clips them. A dropdown list
  is never taller than the window, and when it fits on neither side of its trigger it
  keeps to the window's top edge. Acceptance:
  `a Sheets dialog taller than the window scrolls and keeps its dropdowns whole`.
- **Acceptance:**
  - `Sheets chrome follows language and theme live`
  - `Sheets background selection keeps the shell language menu open`
  - `Sheets cell focus stays inside the active editor window`
  - `a narrow window folds ribbon groups instead of scrolling them away`
  - `a new sheets document is not marked unsaved before any edit`
  - `the ribbon renders every tab from the command registry`
  - `every registry command is handled by the chrome or the dispatcher`
  - `Sheets dialogs: aria-modal, Escape closes, Tab stays inside`
  - Toggles and selections are not shown by colour alone: Bold, Italic, Underline,
    Strikethrough and Wrap Text are named and carry aria-pressed, Sheet Options checks
    are checkboxes, the current ribbon tab is `aria-current`, dialog tabs are a
    tablist, Name Manager rows are buttons, and the zoom slider is named with its
    value as a percentage. Numbers in the chrome and status messages follow the app
    language (`Intl`), and Goal Seek reads its decimal separator. Acceptance:
    `Bold, Italic, Underline and Strikethrough are named and expose their state`,
    `the zoom slider is named and reads its value as a percentage in the app language`,
    `Name Manager rows are selectable from the keyboard`,
    `Goal Seek reads a decimal comma in French`,
    `formats counts and percentages with the app language, not the browser locale`.
  - `ribbon header z-order lift` (a ribbon popover lifts the header; a dialog's does not)
  - `every chrome dictionary has every English key with the same placeholders`
  - The existing Sheets E2E: corpus round trips, cell edit keeps other ZIP members,
    context menu, phone width, File menu on Linux and macOS, AI visibility.
