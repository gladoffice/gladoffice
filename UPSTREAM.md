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
| pdf2docx     | `6f20ab6380`    | 122           |
| pptx-engine  | `2490e20db8`    | open          |
| pptx-ops     | `2490e20db8`    | open          |
| pptx-render  | `2490e20db8`    | open          |
| xlsx-gateway | `2490e20db8`    | open          |
| docx-engine  | `6f20ab6380`    | 2982          |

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
- Given up: our wording of the note on repeated headers; upstream's says the same.

### docx-engine

Our fields on upstream's interfaces stand in `src/glad/model.ts`. Where no test is named, it is in
`tests/glad/upstream-corrections.test.ts`. What a save must keep is in
docs/spec/docs-source-roundtrip.md, what the page must show in docs/spec/docs-word-fidelity.md.

- `src/parse.ts`: calls into `src/glad/` for whole-block revisions (`tests/block-revision-xml.test.ts`),
  field code kept as read (`tests/fields-set-symbol.test.ts`, `tests/citation-notes.test.ts`), inline
  content controls (`tests/inline-sdt.test.ts`), the lines, boxes and pictures of headers
  (`tests/hf-paragraphs.test.ts`), hidden drawings, canvases and side wrap
  (`tests/drawing-shapes-fidelity.test.ts`), text beside charts and SmartArt
  (`tests/anchored-drawing-text.test.ts`), linked pictures as a placeholder
  (`tests/linked-image.test.ts`), our equation converter (`tests/math-display.test.ts`), page paper
  (`tests/sections.test.ts`), the link around an equation, note mark or field, and the grid space
  after a short row. In its lines: a colour read from the run's fill marked as read, conditions of a table style that switch bold or a colour
  off (`tests/table-style-cond-off.test.ts`), a row's own cell margins
  (`tests/row-cell-margin-exception.test.ts`), and colours that are no colour
  (`tests/colour-attributes.test.ts`).
- `src/patch.ts`: calls into `src/glad/` for edited paragraphs, pictures, ids, header parts, notes and
  comments (`tests/para-id.test.ts`, `tests/hf-unlink-copy.test.ts`, `tests/notes.test.ts`,
  `tests/comments.test.ts`, `tests/svg-image.test.ts`). In its lines: a relationship id written `r:id`,
  a section without a page size, a header reference written as an element pair
  (`tests/watermark-spec.test.ts`, `tests/hf-reference-quote-forms.test.ts`).
- `src/generate.ts`: calls into `src/glad/` for runs with markup around them, cells, kept rows, box
  content, a turned picture's room and paragraph settings from a clipboard
  (`tests/ppr-attribute-escaping.test.ts`, `tests/tracked-properties.test.ts`). In its lines: `w:jc` put
  in schema order, comments and white space in tags (`tests/image-edit.test.ts`,
  `tests/hostile-input.test.ts`), a list's second and third level
  (`tests/numbering-defs.test.ts`), `w:em` escaped,
  a `w:hAnsi` that stands alone kept (`apps/docs/tests/inline-kept.test.ts`), one range around moved text that was changed since.
- `src/section.ts`: a section's tracked older copy is neither read nor changed; A4 is the page of a
  section without one. Test: `tests/sections.test.ts`.
- `src/parse-sdt.ts`: a control nested in a control, and tracked tables in one. Test: `tests/sdt.test.ts`.
- `src/parse-xml-text.ts`, `src/xml-utils.ts`: references decoded once, characters XML does not allow,
  line breaks in attributes, a colour that is no colour. Tests: `tests/entity-decoding.test.ts`,
  `tests/xml-attr-escape.test.ts`, `tests/colour-attributes.test.ts`.
- `src/blank.ts`, `src/doc-properties.ts`: three styles of our gallery, any page size, settings always
  written, our name as the application. Test: `tests/blank-template.test.ts`.
- `src/chart.ts`: colours of the chart area and title, labels off, a workbook that inflates past the
  limits. Tests: `tests/chart-insert.test.ts`, `tests/chart-workbook-bomb.test.ts`.
- `src/parse-block-passes.ts`: the order of a drawing at the base. Test: `tests/drawing-shapes-fidelity.test.ts`.
- `src/parse-drawing-geometry.ts`, `src/parse-vml.ts`, `src/watermark.ts`: line strokes, and WordArt
  as painted. Tests: `tests/drawing-shapes-fidelity.test.ts`, `tests/watermark-paint.test.ts`.
- `src/parse-fields.ts`, `src/parse-props.ts`, `src/eq-field.ts`: SET and SYMBOL results, the fields of
  every reference manager, positional tabs and controls as runs of their own, `zh-Hant-TW`. Tests:
  `tests/fields-set-symbol.test.ts`, `tests/citation-notes.test.ts`, `tests/inline-sdt.test.ts`.
- `src/table-style-cells.ts`: the first condition that says so switches bold or a colour on or off.
  Test: `tests/table-style-cond-off.test.ts`.
- `src/parse-styles.ts`: Word's own defaults without `w:docDefaults`; bold and colour switched off.
  Tests: `tests/built-in-doc-defaults.test.ts`, `tests/table-style-cond-off.test.ts`.
- `src/resolve-props.ts`: `w:numId` 0 takes the list's indent away too.
- `src/sources.ts`: a corporate author ends with a stop in an APA bibliography.
- `src/style-upsert.ts`: shading and gallery order of a style. Test: `tests/built-in-style-upsert.test.ts`.
- `src/text-patch.ts`: a changed number of paragraphs. Test: `tests/text-patch.test.ts`.
- `src/metafile.ts`, `src/tiff.ts`: limits before the decoders. Test: `tests/tiff-dims.test.ts`.
- `src/notes.ts`: the indent of a note. Test: `tests/note-styles.test.ts`.
- `src/list-markers.ts`: Arabic letters as numbers. Test: `tests/numbering-defs.test.ts`.
- `src/resource-cleanup.ts`: the picture under Word's artistic effect. Test: `tests/replace-image-vml.test.ts`.
- `src/run-picture.ts`: turned and resized in one step. Test: `tests/image-edit.test.ts`.
- `src/revision-xml.ts`: a table that loses its last row goes.
- `src/index.ts`, `src/types.ts`: our exports, and fields inside upstream's nested types.
- `src/zip-load.ts`, `tests/roundtrip.test.ts`: only line breaks, which `bun run format:check` asks for.
- `tests/compare-leftovers.test.ts`, `tests/compare-merged-columns.test.ts`,
  `tests/compare-paragraph-format-authors.test.ts`, `tests/compare.test.ts`,
  `tests/revisions.test.ts`: a changed table is its old rows deleted and its new rows inserted, as
  Word writes it, not one wrapper around the table (docs/spec/docs-source-roundtrip.md); three cases
  wait for the redo of Track Changes (`it.fails`).
- `tests/blank-template.test.ts`, `tests/bugfix-regressions.test.ts`,
  `tests/built-in-doc-defaults.test.ts`, `tests/caption-number-format.test.ts`,
  `tests/chart-insert.test.ts`, `tests/comments.test.ts`,
  `tests/content-loss-pic-caption-cell-math.test.ts`, `tests/deep-nested-table.test.ts`,
  `tests/drawing-docpr-id.test.ts`, `tests/entity-decoding.test.ts`, `tests/field-display.test.ts`,
  `tests/font-settings.test.ts`, `tests/header-footer-rich.test.ts`, `tests/helpers/build-docx.ts`,
  `tests/hf-anchored-textbox.test.ts`, `tests/hf-cell-rewrite.test.ts`,
  `tests/hf-deleted-content.test.ts`, `tests/hf-field-results.test.ts`, `tests/hf-images.test.ts`,
  `tests/hf-picture-edit.test.ts`, `tests/hf-picture-empty-rels.test.ts`,
  `tests/hf-picture-links.test.ts`,
  `tests/hf-reference-quote-forms.test.ts`, `tests/hf-strip-rows.test.ts`,
  `tests/hf-variants.test.ts`, `tests/hostile-input.test.ts`, `tests/image-edit.test.ts`,
  `tests/image-wrap.test.ts`, `tests/insert-and-layout.test.ts`, `tests/linked-image.test.ts`,
  `tests/math.test.ts`, `tests/mathtype-roundtrip.test.ts`, `tests/metafile-render.test.ts`,
  `tests/new-cell-picture.test.ts`, `tests/notes.test.ts`, `tests/numbering-defs.test.ts`,
  `tests/page-rel-v-from.test.ts`, `tests/para-mark-color.test.ts`,
  `tests/rels-id-quote-styles.test.ts`, `tests/resource-cleanup.test.ts`,
  `tests/scan-multiple-body.test.ts`, `tests/sdt.test.ts`, `tests/sections.test.ts`,
  `tests/smartart-ole.test.ts`, `tests/style-link-bidi-defaults.test.ts`,
  `tests/svg-picture.test.ts`, `tests/table-formula-field.test.ts`,
  `tests/table-grid-reconcile.test.ts`, `tests/text-patch.test.ts`, `tests/tiff-dims.test.ts`,
  `tests/verify16-p1p2.test.ts`, `tests/vml-textbox.test.ts`, `tests/w14-text-outline.test.ts`,
  `tests/watermark-spec.test.ts`, `tests/zip-local-names.test.ts`: cases of ours beside upstream's,
  and expectations that a change above turns.
