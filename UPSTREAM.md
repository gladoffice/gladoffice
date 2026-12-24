<!-- SPDX-License-Identifier: Apache-2.0 -->

# Upstream provenance

Source repository: https://github.com/genspark-ai/genoffice
Branch: main
Commit: 2490e20db8a9e89feb95a6914211c9aad3b34a2b
Cloned: 2026-10-07 UTC
Remote `upstream` preserves original history; target `origin` is https://github.com/gladoffice/gladoffice.
Upstream source is Apache-2.0 except separately licensed third-party assets and excluded enterprise source. New GladOffice code is Apache-2.0 too. Original legal notices are retained.

The commit above is the clone. The engine packages have moved on since; each has its own commit:

| engine       | upstream commit | changed lines |
| ------------ | --------------- | ------------- |
| zip-gate     | `6f20ab6380`    | 6             |
| font-metrics | `6f20ab6380`    | 14            |
| html2docx    | `6f20ab6380`    | 229           |
| file-parse   | `6f20ab6380`    | 8             |
| pdf2docx     | `6f20ab6380`    | 136           |
| pptx-engine  | `2490e20db8`    | open          |
| pptx-ops     | `2490e20db8`    | open          |
| pptx-render  | `2490e20db8`    | open          |
| xlsx-gateway | `6f20ab6380`    | 6427          |
| xlsx-engine  | `6f20ab6380`    | 7143          |
| docx-engine  | `2490e20db8`    | open          |

"Changed lines" counts the lines added and removed in files that upstream has too, tests
included. `bun run check:upstream` fails when an engine has more than its number, or when a
changed file is not listed below. `open`: the engine is not split yet, so it is only reported.

## Where a change of ours goes

The first that fits:

1. Upstream does the same now: take theirs, delete ours.
2. Our code only calls the engine: a GladOffice package.
3. The engine calls our code: a file of ours in the engine's folder, `src/glad/<name>.ts`, with one
   import and one call in upstream's file. Upstream never has that folder, so it cannot conflict. A
   package of its own would make a dependency cycle.
4. Only then an edit in upstream's lines, listed under "Our changes".

Upstream's text never moves to another file: a later fix to it would not be offered, and nothing
would say so.

## How an update works

Each engine has a line of vendor commits: upstream's package alone at one commit, after a few
mechanical rules (`vendorText` in `tools/upstream.mjs`: the package scope, our type checker and
TypeScript version, the `Buffer` import where the code runs in a browser, a temp folder for the
tests, and the notice in a file the rules changed). They are parents of our own commits, so git
merges from the right base in any full clone. **Merge a branch that holds one with a merge
commit; a rebase, a squash or a cherry-pick loses it.** If that happened, run `update` with the
commit in the table above again (`init` if the engine has no vendor commit left).

## Update an engine

In a worktree of its own, with nothing uncommitted. One engine at a time, in the order of the
table; pptx-engine, pptx-ops and pptx-render belong together.

```bash
git remote add upstream https://github.com/genspark-ai/genoffice   # once in a new clone
git fetch upstream
git log --oneline <commit in the table>..upstream/main -- packages/<engine>   # what is new
node tools/upstream.mjs update <engine> <new upstream commit>
```

The command takes only a commit of `upstream/main` that is newer than the last one. It writes the
vendor commit, merges it and prints the conflict places. Then:

1. Resolve them: read why each side changed the line, and use the order above.
2. `bun install --lockfile-only` if a `package.json` changed; check a new dependency's licence and
   add it to NOTICE.md.
3. `bun run --filter @gladoffice/<engine> typecheck`, the same for the packages and apps that
   import it, and their tests.
4. Set the engine's commit and changed lines in the table, and correct its list below.
   `bun run check:upstream` prints the number.
5. `bun run check:licence-headers`, then `git commit` (the merge message is ready).

To give up: `git merge --abort`.

## Our changes

Per engine: file, why, and the test that fails without it.

### zip-gate

- `src/index.ts`: `verifiedSize` is exported, for our gate. The package's entry is
  `src/glad/index.ts`: it reads the directory as JSZip does, ZIP64 included, refuses layouts that
  two readers could take differently, and has our lower limits (docs/spec/quality.md, Malformed
  files). Tests: `tests/glad/`.

### font-metrics

- `tests/font-covering.test.ts`: a noncharacter in place of U+0378, which GNU Unifont on GitHub's
  Ubuntu maps.
- `tests/woff2.test.ts`: our name of the Korean subset; we have no Thai one.

### html2docx

- `src/drivers/electron.ts`: left out, as nothing here runs it and it needs Electron's types.
- `src/generate.ts`, `src/generate/page-settings.ts`, `src/generate/table-renderers.ts`: bytes
  without Node's Buffer, zlib and process, as we convert in a browser
  (`tests/glad/png.test.ts`, e2e/web/code.spec.ts).

### file-parse

- `src/docx.ts`: one call before the scan. `src/glad/other-text.ts` writes equations, symbols, form
  dropdowns and check boxes, WordArt, note numbers, chart titles and SmartArt into the parts as
  `w:t`, as the AI panel reads Word attachments with it
  (`packages/ai-web/src/agent-attachments-office.ts`). Test: `tests/glad/other-text.test.ts`.
- `package.json`: the two packages it uses for them, i18n (note numbers) and math-latex.
- `tests/docx-text-light.test.ts`: a Wingdings symbol reads as the sign it shows, not as its
  private-use code.

### pdf2docx

- `src/pipeline.ts`: `readIrDocument` runs the page loop over any reader of pages, and
  `graphicsGuard` can be off: the Design export (docs/spec/design-docx-export.md). Test:
  `tests/glad/convert-pages.test.ts`.
- `src/analyze/blocks.ts`, `src/analyze/chars.ts`: the Design export's own paragraphs. Test:
  `tests/glad/names-and-bullets.test.ts`.
- `src/rebuild/index.ts`: a picture pinned behind the text can leave the margins alone, and a
  numbered list goes on counting over a page break. Tests: `tests/glad/margins.test.ts`,
  `tests/glad/list-over-pages.test.ts`.
- `src/analyze/furniture.ts`, `src/analyze/footnotes.ts`: a repeated line leaves the page only when
  the header or footer carries it; a two-page document has headers too. Tests:
  `tests/glad/furniture.test.ts`, and `tests/furniture.test.ts`, where upstream expects one copy
  to stay.
- `src/analyze/vector.ts`: a watermark over the text is not rasterized with it. Test:
  `tests/glad/watermark.test.ts`.
- `src/analyze/lists.ts`, `src/extract/fontname.ts`: the symbol-font bullets, and `SimSun,Bold`, as
  Word writes them. Test: `tests/glad/names-and-bullets.test.ts`.
- `src/rebuild-pptx/rebuild.ts`: a fill painted twice is one shape. Test: `tests/glad/fills.test.ts`.
- `tests/canvas-rebuild.test.ts`, `tests/links.test.ts`, `tests/rebuild.test.ts`: a saved `<w:p>` has a
  `w14:paraId`, which is our docx-engine's.
- Given up: our wording of the note on repeated headers; upstream's says the same.

### xlsx-gateway

Packages and workbooks are read as XML by our reader (`@gladoffice/ooxml-repair/opc`,
`src/glad/canonical-xml.ts`, `src/glad/xlsx-workbook-xml.ts`): either quote, any prefix, end tags,
comments, any order of attributes. Upstream's patterns miss those files or write them wrongly.
"XML reader" below means that. Tests: `tests/xml-attribute-edits.test.ts`,
`tests/workbook-parts.test.ts`, `tests/canonical-xml.test.ts`, `tests/package-xml-anchors.test.ts`.

- `src/domain/workbook-dsl.ts`, `src/domain/in-memory-workbook.ts`, `src/domain/workbook.types.ts`,
  `src/shared/edit-schemas.ts`: the ops of our app, CLI and MCP and their messages
  (docs/spec/sheets-agent.md). `protect_sheet` takes no password and `add_image` no `placement`, which
  nothing of ours carries out yet. Tests: apps/sheets/tests, packages/cli/tests/xlsx-dsl.test.ts.
- `src/domain/sort-range.ts`: more than one sort key. Test: `tests/sort-range.test.ts`.
- `src/domain/formula-shift.ts`: one reader of references (`src/glad/sheet-references.ts`); a range's
  far end stops at the edge of the grid, as in Excel. Test: `tests/formula-shift.test.ts`, where
  upstream expects `#REF!`.
- `src/domain/chart-visual.ts`: a new chart has one size over any column widths. Test:
  `tests/chart-visual-size.test.ts`.
- `src/domain/pivot-layout.ts`, `src/gateway/xlsx-pivot.ts`, `src/gateway/xlsx-pivot-add.ts`,
  `src/gateway/xlsx-pivot-expand.ts`: the caption row, header texts and number formats as Excel
  writes them; XML reader; a source read in one pass; a refresh names its pivot, as two can share
  a cache. Tests: `tests/pivot-layout-excel.test.ts`, `tests/pivot-relayout-roundtrip.test.ts`,
  apps/sheets/tests/xlsx-pivot-add.test.ts and xlsx-pivot-expand.test.ts.
- `src/gateway/xlsx-gateway.ts`, `src/gateway/xlsx-pivot-add.ts`: the shared strings are read by
  `src/glad/shared-strings.ts`: empty items count, a reading above the letters does not. Test:
  `tests/shared-strings.test.ts`.
- `src/gateway/xlsx-gateway.ts`: the save calls our steps (`src/glad/save-parts.ts`, kept formula
  results, table growth, spilled formulas) and keeps untouched parts byte for byte. Tests:
  `tests/non-value-saves.test.ts`, `tests/formula-results.test.ts`, `tests/self-closing-cell-patch.test.ts`.
- `src/gateway/xlsx-sheet-clone.ts`: a copy's sparklines, linked text boxes and filtered charts read the
  copy; what cannot be copied is told before the copy (`src/glad/sheet-copy.ts`). Test: `tests/sheet-copy.test.ts`.
- `src/domain/workbook-dsl.ts` (`showDataAs`): only the modes `dataField@showDataAs` can hold
  (`src/glad/pivot-show-as.ts`); goes when upstream writes the others as Excel does.
- `src/gateway/xlsx-structure.ts`: upstream's movers of references and ranged elements are gone for
  ours, which the editor uses too (`src/glad/move-references.ts`, `src/glad/move-sheet.ts`,
  `src/glad/formula-locations.ts`): deleted cells become `#REF!` in place of a refused save, every
  place that holds a position follows, a table's filter and sort too. A fix of upstream's to one of
  those movers is looked at in ours. Tests: `tests/move-sheet.test.ts`, `tests/move-save.test.ts`,
  `tests/structural-deleted-references.test.ts`, `tests/structural-shared-group-cut.test.ts`,
  `tests/structural-cross-sheet.test.ts`, `tests/structural-pivot-source.test.ts` and
  `tests/table-headers.test.ts`.
- `src/gateway/xlsx-structure.ts`, `src/gateway/xlsx-filter.ts`, `src/gateway/xlsx-hyperlinks.ts`,
  `src/gateway/xlsx-defined-names.ts`: rows, merges, links and names take one pass for all their
  changes (`src/glad/batched-ops.ts`), as a save has no count limit. Test: `tests/batched-ops.test.ts`.
- `src/gateway/xlsx-sheets.ts`, `src/gateway/xlsx-gateway.ts` (`formulaXml`),
  `src/gateway/xlsx-cf.ts` (`element`), `src/gateway/xlsx-defined-names.ts`,
  `src/gateway/xlsx-pivot-add.ts` and `src/gateway/xlsx-pivot-expand.ts` (`longText`),
  `src/shared/edit-schemas.ts` (chart texts), `src/domain/workbook-dsl.ts`: Excel's
  limits (`src/glad/excel-limits.ts`). Test: `tests/excel-limits.test.ts`.
- `src/gateway/xlsx-sheets.ts`, `src/gateway/xlsx-defined-names.ts`, `src/gateway/xlsx-page-setup.ts`,
  `src/gateway/xlsx-protection.ts`, `src/gateway/xlsx-table-add.ts`, `src/gateway/xlsx-hyperlinks.ts`,
  `src/gateway/xlsx-namespace.ts`: XML reader.
- `src/gateway/xlsx-notes.ts`: notes follow moved cells (`src/glad/move-notes.ts`), threads go or become
  notes before upstream's writer sees them (`src/glad/threads.ts`); the notes' own drawing beside a
  header's; strict files; XML reader. Test: `tests/threads-removed.test.ts`.
- `tests/threaded-comments-sync.test.ts`: a note without a thread's id is an ordinary note, never an
  edit in its writer's name.
- `src/gateway/xlsx-drawing-add.ts`, `src/gateway/xlsx-drawing-edit.ts`: a shape's text and a picture's
  source (`src/glad/shape-content.ts`); XML reader. Tests: `tests/xlsx-drawing-shape-edit.test.ts`,
  `tests/picture-replacement.test.ts`.
- `src/gateway/xlsx-chart.ts`: calls our chart writers for axis units, secondary axes and trendlines, and
  `src/glad/chart-labels.ts` where the type or stacking changes. Test: `tests/chart-labels.test.ts`.
- `src/gateway/xlsx-chart.ts`, `src/gateway/xlsx-drawing-add.ts`, `src/domain/chart-visual.ts`,
  `src/shared/edit-schemas.ts`: a blank cell of a chart has no point in the file
  (`src/glad/chart-values.ts`). Test: `tests/chart-values.test.ts`.
- `src/gateway/xlsx-cf.ts`, `src/gateway/xlsx-dv.ts`: rules of a range replaced alone; formula
  thresholds without `=`; XML reader. Test: `tests/cf-threshold-finite.test.ts`.
- `src/gateway/xlsx-cf.ts`: a data bar with extended settings is not moved to other cells
  (`src/glad/linked-rules.ts`). Test: `tests/linked-rules.test.ts`.
- The writers of links, validation, conditional formats, notes, drawings, page setup, merges, filters
  (`src/gateway/xlsx-filter.ts`), the dimension and `src/gateway/xlsx-sparkline.ts`: a new element is
  placed by `src/glad/sheet-children.ts`, not before the first tag of a list found anywhere in the text;
  `src/gateway/xlsx-table-add.ts` asks it for the sheet's own filter. Test: `tests/sheet-children.test.ts`.
- `src/gateway/xlsx-filter.ts`: a filter written over the same cells keeps the sort and the hidden
  buttons (`src/glad/filter-parts.ts`), and a column can say its criterion as the file does. Test: `apps/sheets/tests/filter-kept-criteria.test.ts`.
- `src/gateway/xlsx-gateway.ts`, `src/gateway/xlsx-structure.ts`: a written header cell renames its
  table column and the formulas that name it (`src/glad/table-headers.ts`). Test:
  `tests/table-headers.test.ts`.
- `vitest.config.ts`: checks the order of the elements of every sheet a test saves
  (`tests/sheet-order.ts`).
- `src/gateway/xlsx-styles.ts`: distributed alignment. `src/gateway/xlsx-theme.ts`: a `$` in a theme's
  name is text.
- `src/gateway/csv-import.ts`: `sep=` before a CR alone; a CR in a quoted field can stay. Test:
  `tests/csv-delimiters.test.ts`.
- `src/gateway/future-functions.ts`: the REGEX functions, and which formulas spill
  (`src/glad/spill-rule.ts`).
- `package.json`, `src/gateway/xlsx-sheet-clone.ts`, `src/gateway/xlsx-default-styles.ts`: Node through
  `#node` (`src/glad/node.ts`, `src/glad/node-browser.ts`), as we run in a browser.
- Upstream's tests that expect another result: `tests/pivot-show-values-as.test.ts` (our caption row),
  `tests/read-basic-workbook-dangling-sheet.test.ts` (another message),
  `tests/read-sheet-rows.test.ts` (a package needs its `_rels/.rels`),
  `tests/structural-shared-group-cut.test.ts` (an unchanged formula keeps its `&quot;`),
  `tests/sheet-protection.test.ts` (more time for 200,000 digests).

### xlsx-engine

Upstream's reader in Rust: `apps/sheets/native/xlsx-engine`, there and here. Upstream runs it as a
program of its own on files; we call it with bytes in a browser worker, the desktop app and the
CLI. So its files are in memory (`src/glad/memory_files.rs`, named like `std::fs`), and a sheet is
read to its end at the first question (feature `single-thread`, on by default). The tests of ours
are `src/glad/*_tests.rs`; "reader tests" below means `src/glad/reader_tests.rs`.

- `src/main.rs`, `src/protocol.rs`, `.cargo/config.toml`: left out, as nothing here runs a program.
- `src/recalc.rs`: left out for `src/glad/recalc.rs`, as upstream's needs IronCalc 0.9 and ours is the
  patched 0.7.1 in `packages/xlsx-wasm/vendor`. Goes when that is updated. Test:
  `src/glad/recalc_tests.rs`.
- `src/external_links.rs`, `src/valueless_cells.rs`, `src/rels_normalize.rs`: left out, as only
  upstream's recalculation calls them. Two of its fixes are in our copy of IronCalc's importer instead
  (`packages/xlsx-wasm/vendor/README.md`): a cell without a value is blank (cb76f9df1b), and a workbook
  whose formats omit `xfId` recalculates (51c3e2abb8). Test: `src/glad/recalc_tests.rs`.
- `src/chunks.rs`: left out for `src/glad/chunks.rs`: a block of cells stays in memory as it is.
- `src/lib.rs`: files in memory; no clock to wait by in a browser worker; which tabs are chart or dialog
  sheets (`src/glad/chart_sheets.rs`); the workbook's date system for ISO dates. Tests:
  `src/glad/browser_tests.rs`, reader tests.
- `src/archive.rs`, `src/xml_util.rs`: the checks and readers take any source, for the archives of
  `src/glad/browser.rs`. Test: `src/glad/package_tests.rs`.
- `src/richdata.rs`, `src/spreadsheetml.rs`, `src/xls_biff.rs`, `src/visuals/source_formats.rs`: files in
  memory.
- `src/types.rs`, `src/shared_strings.rs`, `src/filter.rs`, `src/find.rs`: the cells that name one shared
  string share its text and runs; fields for chart sheets and for the average rules. Reader tests.
- `src/workbook.rs`: a shared string is cut to Excel's limit and its runs spell its text
  (`src/glad/shared_text.rs`); only the names the save cannot copy block a sheet's copy. Reader tests.
- `src/worksheet.rs`, `src/lib.rs`, `src/types.rs`: what stands inside the sheet's `<autoFilter>`,
  for the criteria the grid has no form for (`file-criteria.ts` in the editor). Reader tests.
- `src/worksheet.rs`: page breaks of a saved custom view are not the sheet's; an empty logical value is
  none; ISO dates; the average rules' attributes; `#`, `@` and LET names as Excel shows them
  (`src/glad/display_forms.rs`). Reader tests.
- `src/visuals.rs`, `src/visuals/charts.rs`, `src/visuals/drawing.rs`, `src/visuals/styles.rs`: linked
  pictures, a chart's data table and trendline labels (`src/glad/visuals.rs`), "Justify distributed",
  the year of number format 22, escapes in notes; a thread comes beside its note, not in its place, as the
  save knows it by the note. Tests: `src/glad/visuals_tests.rs`, reader tests.
- `src/convert.rs`: the readers and formulas of `src/glad/convert.rs` (array formulas, more of
  OpenFormula, no dense ranges for .xlsx and .xlsb) and durations. Test: `src/glad/convert_tests.rs`.
- `src/xlsx_package.rs`, `src/ods_layout.rs`: a duration's number format, and the cell styles without
  which the formula engine refuses the file. Tests: `src/glad/convert_tests.rs`,
  `src/glad/recalc_tests.rs`.
- `Cargo.toml`, `Cargo.lock`: our formula engine, and `cfb` for the array formulas of an .xls.
- `src/tests.rs`, `src/visuals/tests.rs`: shared text, files in memory, and the results above that
  differ from upstream's.
