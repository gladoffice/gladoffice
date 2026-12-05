<!-- SPDX-License-Identifier: MIT -->

# IronCalc browser dependency patch

Source: crates.io `ironcalc` 0.7.1 and `ironcalc_base` 0.7.1; original repository https://github.com/ironcalc/IronCalc, source commit `5e90d02ed2dc60542d4f219e50c42715c40b390a`, package paths `xlsx` and `base`. Both crates are applied through `[patch.crates-io]` in `../rust/Cargo.toml`.

## ironcalc

The source is retained unchanged except for two edits, each marked Modified by GladOffice. `ironcalc/Cargo.toml` changes only the ZIP dependency to `default-features = false, features = ["deflate"]`. OOXML ZIPs use DEFLATE/STORED. This excludes unused bzip2/zstd C build dependencies and AES encryption from the browser module; password-encrypted/other-codec files are not supported.

`ironcalc/src/import/worksheets.rs` (2026-11-19, owner-approved): the worksheet relationships loop skips non-element children (`.filter(|node| node.is_element())`). Upstream reads every child of `<Relationships>`, so the whitespace text LibreOffice writes between the elements failed the import with `Missing "Type" XML attribute` for any LibreOffice workbook with a table, comments or a drawing. Reported for upstream (IronCalc `xlsx/src/import/worksheets.rs`, `load_sheet_rels`); drop this edit when a release carries the fix.

## ironcalc_base

The formula engine, vendored to add the functions the published crate lacks (owner approval 2026-11-18; owner decision 2026-12-02: vendored, which replaces the 2026-11-07 and 2026-11-25 decisions to keep it unvendored). See docs/spec/editors/spreadsheet.md, Formula functions the headless engine adds. The manifest and the bitcode language tables are unchanged, so no dependency is added. Every other file is the published crate's, byte for byte. Changes, each changed upstream file marked Modified by GladOffice under the crate's SPDX line:

- `src/functions/gladoffice.rs`, `src/functions/gladoffice/arrays.rs`, `src/functions/gladoffice/regex_subset.rs` (new, GladOffice's, Apache-2.0): LET (a reference, name or constant written out where its name is read, any other value computed once per context: `let_value`), HYPERLINK, FORECAST, FORECAST.LINEAR, REGEXTEST (over the pattern subset the editor shares) and SUMPRODUCT; element-wise comparison and negation inside SUMPRODUCT, with whole columns cut to the used rows and a cell cap; implicit intersection of a range compared or signed in a single-value argument of a legacy formula; "not computed" (#NAME?, the file's value kept) for whatever the engine is not sure matches Excel, for the whole formula and its readers; and the added names (looked up after the language tables).
- `src/functions/mod.rs`: the new `Function` variants, their names, `_xlfn.` storage names and dispatch.
- `src/expressions/parser/static_analysis.rs`: their argument signatures, and `scalar_arguments_of` for the legacy intersection.
- `src/expressions/parser/mod.rs`: `--x` keeps both negations (it was folded away, so `--TRUE` stayed TRUE).
- `src/model.rs`: hooks into `functions/gladoffice`: a formula cell's evaluation (`evaluate_formula`, `note_evaluated`), ranges in an array context (`context_range`), and the operands of comparisons and unary minus (`compare_operands`, `unary_operand`); `evaluate` starts with `begin_evaluation`; `parse_reference` reads by character, so a sheet name past ASCII (`Café!A1`) parses; a stored error whose origin does not parse keeps its message; a LET name in use (`WrongVariableKind`) reads its computed value (`let_value`); `&` predicts its length and any function's text result stops at Excel's 32,767 UTF-16 units (#VALUE!, `TextBudget`, `text_too_long`).
- `src/functions/text.rs`: CONCAT, CONCATENATE, TEXTJOIN, REPT and SUBSTITUTE predict their text's length in UTF-16 units before building it (`TextBudget`; REPT counted UTF-8 bytes in 32 bits, `REPT("xx",2E9)` wrapped past it; CONCAT copied the whole text for every piece), and so does UPPER (`ß` becomes `SS`); TEXTJOIN takes a list of delimiters (a range read a cell at a time as each is used) and uses them in turn, builds its text in place and skips an empty text when ignore_empty is TRUE (`Joined`, `textjoin_push`).
- `src/functions/text_util.rs`: SUBSTITUTE counts instances without overlap (`SUBSTITUTE("aaa","aa","X",2)` is `aaa`); `text.rs` takes three or four SUBSTITUTE arguments (upstream let two through to an out-of-bounds read).
- FORECAST multiplies its slope and distance as mantissas and binary exponents (`scaled_product`), so a result in range is found even where the slope alone underflows (`FORECAST(1E200,{-1E-200,1E-200},{-1E200,1E200})` is 1E-200), and divides x's and y's past a quarter of the largest number by 4 (exact) before it centres them, so no mean, deviation or distance overflows when the result is finite (`FORECAST(1E308,{1,2},{-1E308,-9E307})` is 21, `FORECAST(0,{1,2,2,2,2},{-1.6E308,1.6E308,1.6E308,1.6E308,1.6E308})` is 1.5).
- `src/functions/mathematical.rs`: BASE's minimum length past 255 is #NUM!, as in Excel, before padding is allocated (`BASE(1,2,1E15)` aborted).
- `src/functions/information.rs`: ISREF of INDIRECT, OFFSET or a computed LET value is TRUE only when this call resolves a reference (`isref_of_value`); a value the engine does not compute stays #N/IMPL!.
- `src/functions/lookup_and_reference.rs`: INDIRECT with a TRUE a1 argument reads A1 style (only R1C1 is #N/IMPL!), and a defined name that is a reference resolves to it, the sheet's own name first (`INDIRECT("Rate")`); a sheet-qualified name is that sheet's own name, from any sheet (`INDIRECT("'My Sheet'!Rate")`).
- `src/expressions/utils/mod.rs`: a column of more than three letters is no column (`column_to_number`); a longer word, such as a name read by INDIRECT, overflowed the number (a panic in debug builds, a wrapped column in release).
- `src/utils.rs`: a reference range written bottom-up or right-to-left (a defined name `$A$3:$A$1`) is parsed top-left to bottom-right (its size was negative), for defined names and INDIRECT alike; upstream's `test_parse_range_references` expects the corners so.
- `src/arithmetic.rs`: arithmetic between two arrays checks the result's size before building it (`array_arithmetic_refused`); a result that overflows is #NUM! (`(1E200*1E200)=0` was TRUE).
- `src/cast.rs`: a range cast to an array for arithmetic (`=SUM(A1:XFD1048576*1)`) is not computed over one whole column's cells, before it is built (`refuse_large_range`), nor past 32 MiB of text copied (`refuse_large_text`); `src/functions/mod.rs` makes the `gladoffice` module crate-visible for it.
- `src/expressions/parser/stringify.rs`: a comparison, `&` or a product under a minus sign, and an operation under `%`, are written in brackets (`-(-A1:A3>0)` was written for `--(A1:A3>0)`, `-2*3^2` for `(-(2*3))^2`).
- `src/functions/util.rs`: `compare_values` compares numbers with a tolerance relative to their size (`1E-17>0` was FALSE).
- `src/implicit_intersection.rs`: a range on another sheet is intersected by row and column too (`=-Inputs!A1:A3` was #VALUE!), the range's shape choosing the row or the column match (`=-Inputs!A1:C1` in B1).
- `../rust/Cargo.toml` (GladOffice's WASM crate, from GenOffice): `[patch.crates-io]` points `ironcalc_base` at this copy.
- `src/functions/financial.rs`: array constants in the value and date lists of IRR, MIRR, XNPV and XIRR (`XIRR({-100,110},{45658,46023})` was #VALUE!); MIRR without a positive flow, or at a rate of -100 %, is #DIV/0!; XNPV needs three arguments (two read past the end) and sums the flows at a rate of 0 (was #NUM!). `src/test/test_fn_financial.rs`: upstream's `fn_mirr_div_0` expects #DIV/0! at -100 %, as Excel answers.
- `src/test/test_gladoffice_functions.rs`, `src/test/test_gladoffice_limits.rs` (new, GladOffice's, Apache-2.0) and `src/test/mod.rs`: their tests, including the REGEXTEST case table the editor runs too (`apps/sheets/tests/regextest-cases.json`). `bun run --filter @gladoffice/xlsx-wasm test` runs this crate's whole suite (`test:formula-engine`, `cargo test --locked --lib`).
- `LICENSE-MIT`, `LICENSE-Apache-2.0`: the upstream repository's texts, which the published crate omits (the same files as `ironcalc/`).
- `Cargo.lock`: the published crate's own, unchanged, so its tests build with the versions upstream tested.

To compare with upstream: `diff -r` against `~/.cargo/registry/src/*/ironcalc_base-0.7.1` lists exactly the files above (plus the registry's `.cargo-ok`).

## Both

Upstream dual license is MIT OR Apache-2.0. Both original license texts are retained. This vendor tree is third-party source, not new GladOffice-authored code, apart from the two new files above. The native sidecar crate (`apps/sheets/native/xlsx-engine`, built natively only for its own `cargo test`) still resolves the unmodified registry crates; only the WASM crate, which the browser, the desktop app and the CLI all use, applies these patches.
