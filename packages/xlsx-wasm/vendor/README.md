<!-- SPDX-License-Identifier: MIT -->

# IronCalc browser dependency patch

Source: crates.io `ironcalc` 0.7.1 and `ironcalc_base` 0.7.1; original repository https://github.com/ironcalc/IronCalc, source commit `5e90d02ed2dc60542d4f219e50c42715c40b390a`, package paths `xlsx` and `base`. Both crates are applied through `[patch.crates-io]` in `../rust/Cargo.toml`.

## ironcalc

The source is retained unchanged except for two edits, each marked Modified by GladOffice. `ironcalc/Cargo.toml` changes only the ZIP dependency to `default-features = false, features = ["deflate"]`. OOXML ZIPs use DEFLATE/STORED. This excludes unused bzip2/zstd C build dependencies and AES encryption from the browser module; password-encrypted/other-codec files are not supported.

`ironcalc/src/import/worksheets.rs` (2026-11-19, owner-approved): the worksheet relationships loop skips non-element children (`.filter(|node| node.is_element())`). Upstream reads every child of `<Relationships>`, so the whitespace text LibreOffice writes between the elements failed the import with `Missing "Type" XML attribute` for any LibreOffice workbook with a table, comments or a drawing. Reported for upstream (IronCalc `xlsx/src/import/worksheets.rs`, `load_sheet_rels`); drop this edit when a release carries the fix.

## ironcalc_base

The formula engine, vendored to add the functions the published crate lacks (owner approval 2026-11-18; owner decision 2026-12-02: vendored, which replaces the 2026-11-07 and 2026-11-25 decisions to keep it unvendored). See docs/spec/editors/spreadsheet.md, Formula functions the headless engine adds. The manifest and the bitcode language tables are unchanged, so no dependency is added. Every other file is the published crate's, byte for byte. Changes, each changed upstream file marked Modified by GladOffice under the crate's SPDX line:

- `src/functions/gladoffice.rs` (new, GladOffice's, Apache-2.0): LET, HYPERLINK, FORECAST, FORECAST.LINEAR, REGEXTEST and SUMPRODUCT, element-wise comparison and negation over ranges and arrays, and the added names (looked up after the language tables).
- `src/functions/mod.rs`: the new `Function` variants, their names, `_xlfn.` storage names and dispatch.
- `src/expressions/parser/static_analysis.rs`: their argument signatures.
- `src/expressions/parser/mod.rs`: `--x` keeps both negations (it was folded away, so `--TRUE` stayed TRUE).
- `src/model.rs`: LET names resolve before the #NAME? error; comparisons and unary minus over ranges and arrays go element-wise.
- `src/functions/financial.rs`: array constants in the value and date lists of IRR, MIRR, XNPV and XIRR (`XIRR({-100,110},{45658,46023})` was #VALUE!).
- `src/test/test_gladoffice_functions.rs` (new, GladOffice's, Apache-2.0) and `src/test/mod.rs`: their tests (`cargo test --lib test_gladoffice` in this folder, or the whole suite with `cargo test --lib`).
- `LICENSE-MIT`, `LICENSE-Apache-2.0`: the upstream repository's texts, which the published crate omits (the same files as `ironcalc/`).

To compare with upstream: `diff -r` against `~/.cargo/registry/src/*/ironcalc_base-0.7.1` lists exactly the files above (plus the registry's `Cargo.lock` and `.cargo-ok`, which a vendored crate does not keep).

## Both

Upstream dual license is MIT OR Apache-2.0. Both original license texts are retained. This vendor tree is third-party source, not new GladOffice-authored code, apart from the two new files above. The native sidecar crate (`apps/sheets/native/xlsx-engine`, built natively only for its own `cargo test`) still resolves the unmodified registry crates; only the WASM crate, which the browser, the desktop app and the CLI all use, applies these patches.
