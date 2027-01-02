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
| html2docx    | `8dd25fb523`    | 229           |
| file-parse   | `6f20ab6380`    | 8             |
| pdf2docx     | `6f20ab6380`    | 404           |
| pptx-engine  | `6f20ab6380`    | 1471          |
| pptx-ops     | `6f20ab6380`    | 115           |
| pptx-render  | `6f20ab6380`    | 91            |
| xlsx-gateway | `6f20ab6380`    | 3894          |
| xlsx-engine  | `6f20ab6380`    | 7677          |
| docx-engine  | `6f20ab6380`    | 5670          |

"Changed lines" counts the lines added and removed in files that upstream has too, tests
included. `bun run check:upstream` fails when an engine has another number, more or fewer, or when
a changed file is not listed below: fewer lines can be a call of ours that an update took away. `open`: the engine is not split yet, so it is only reported.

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
tests, the names the PowerPoint engine writes into people's files, and the notice in a file the rules changed). They are parents of our own commits, so git
merges from the right base in any full clone. **Merge a branch that holds one with a merge
commit; a rebase, a squash or a cherry-pick loses it.** If that happened, run `update` with the
commit in the table above again (`init` if the engine has no vendor commit left).

## Update an engine

In a worktree of its own, with nothing uncommitted, after `bun install` and `bun run assets:fetch`
(the type checks and tests need both). `packages/xlsx-wasm/generated` is built
(`packages/xlsx-wasm/README.md`) or copied from another worktree.

```bash
git remote add upstream https://github.com/genspark-ai/genoffice   # once in a new clone
git fetch upstream
git log -1 --format=%h upstream/main                               # <new>: the same for every engine
git log --oneline <commit in the table>..<new> -- packages/<engine>   # what is new
node tools/upstream.mjs update <engine> <new>
```

One engine at a time, in the order of the table. pptx-engine, pptx-ops and pptx-render belong
together, and come before docx-engine, which imports pptx-engine.

The command takes only a commit of `upstream/main` that is newer than the last one, or the last one
again after a change of `vendorText`'s rules. It writes the vendor commit, merges it and prints the
conflict places. `git merge --abort` gives it up.

Before them it prints what upstream changed where ours runs instead: in a function whose first line is
`if (GLAD) return …`, in what only such functions of the file use (unless it is exported), and in a module
of `STOOD_IN`. Such a change merges without a conflict and does nothing: read each one, and bring to our
function what it needs. Then:

1. Resolve them: read why each side changed the line, and use the order above. "Deleted by us"
   (`DU` in `git status --short`) is a file we left out: read upstream's change for what our
   replacement needs too, then `git rm` it.
2. `bun install --lockfile-only` if a `package.json` changed; check a new dependency's licence and
   add it to NOTICE.md.
3. `git add` the files and `git commit` (the message is ready). The checks below compare with the
   history, so they report false problems before it.
4. `node tools/upstream.mjs lost <engine> HEAD~1` lists the lines of ours that are gone. Each needs a
   reason: upstream has it now, or it stands there in another form.
5. `bunx oxlint packages/<engine>` names an import or a function that nothing uses any more: one of
   ours, or a function of upstream's that held a call of ours, which then belongs in its successor.
   `bun run check:upstream` names an export of `src/glad/` that no source uses.
6. `bun run --filter @gladoffice/<engine> typecheck`, and the same for what imports it, also where
   nothing conflicted: a name of upstream's that our files call or stand in for may have changed.

   ```bash
   grep -rlE "@gladoffice/<engine>['/]" packages apps --include=*.ts --include=*.svelte \
     --exclude-dir=node_modules | cut -d/ -f1,2 | sort -u
   ```

7. The engine's tests that changed, its `tests/glad/`, every test its list below names, and the
   tests of what imports it. Only they find a call of ours whose place in upstream's code no longer
   does the work. The browser tests of html2docx need a short `TMPDIR` (Chrome's socket path has a limit).
   A kind that is renamed or new (a transition, an effect, a chart) is often no type error in
   them: import real files with the old and the new engine and compare the result.
8. Set the engine's commit and changed lines in the table, and correct its list below.
   `bun run check:upstream` prints the number. `bun run check:licence-headers`, then commit.

## Our changes

Per engine: file, why, and the test that fails without it.

Every call of `src/glad/` in docx-engine and xlsx-gateway has such a test, in the engine or in what
imports it, but for the few whose loss changes no file; those with no better place are in
`tests/glad/hooks.test.ts`. To see it again, after an
update or for a new call: `node tools/hook-tests.mjs docx-engine src/patch.ts packages/docs-core
apps/docs` (xlsx-gateway: `apps/sheets`) takes each call in that file back alone and names those
that no test misses. A whole engine takes hours.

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

- `src/analyze/index.ts`, `src/analyze/footnotes.ts`: Excel and PowerPoint keep raised footnote
  numbers at both ends. Test: `tests/glad/footnotes.test.ts`.
- `src/extract/index.ts`, `src/extract/pdfium.ts`, `src/ir.ts`, `src/analyze/stream.ts`: carry tagged cell positions from PDFium to borderless tables for Excel when headers bridge columns. Test: `tests/glad/tagged-cells.test.ts`.
- `src/analyze/stream.ts`: rows far apart with the same columns join one table
  (`src/glad/spaced-rows.ts`). Test: `tests/glad/spaced-rows.test.ts`.
- `src/analyze/stream.ts`, `src/analyze/lists.ts`, `src/analyze/index.ts`, `src/pipeline.ts`: rows of
  a label and a text are list items, not a table (`src/glad/label-lists.ts`). Test: `tests/glad/label-lists.test.ts`.

- `src/pipeline.ts`: `readIrDocument` runs the page loop over any reader of pages, and
  `graphicsGuard` can be off: the Design export (docs/spec/design-docx-export.md). Test:
  `tests/glad/convert-pages.test.ts`.
- `src/analyze/blocks.ts`, `src/analyze/chars.ts`: the Design export's own paragraphs. Test:
  `tests/glad/names-and-bullets.test.ts`.
- `src/rebuild/index.ts`: a picture pinned behind the text can leave the margins alone, and a
  numbered list goes on counting over a page break. Tests: `tests/glad/margins.test.ts`,
  `tests/glad/list-over-pages.test.ts`. Tables and text boxes render at save time so their links
  share the document relationships (`tests/glad/word-links.test.ts`).
- `src/analyze/furniture.ts`, `src/analyze/footnotes.ts`: a repeated line leaves the page only when
  the header or footer carries it; a two-page document has headers too. Tests:
  `tests/glad/furniture.test.ts`, and `tests/furniture.test.ts`, where upstream expects one copy
  to stay.
- `src/analyze/furniture.ts`, `src/analyze/toc.ts` (`romanRank` exported), `src/rebuild/index.ts`: page
  numbers from 5, or i, ii, iii, are a PAGE field with their own start and format
  (`src/glad/page-numbers.ts`); numbers that start anew open a section of their own. Test:
  `tests/glad/furniture.test.ts`, and `tests/furniture.test.ts`.
- `src/analyze/vector.ts`: a watermark over the text is not rasterized with it, nor a small table
  whose borders are filled hairlines and that has nothing drawn in it. Tests: `tests/glad/watermark.test.ts`,
  `tests/glad/hairlines.test.ts`.
- `src/analyze/lists.ts`: an item keeps the reference to its footnote. Test: `tests/glad/label-lists.test.ts`.
- `src/analyze/lists.ts`, `src/extract/fontname.ts`: the symbol-font bullets, and `SimSun,Bold`, as
  Word writes them. Test: `tests/glad/names-and-bullets.test.ts`.
- `src/extract/index.ts`: a check box or radio button larger than 24 pt keeps its mark
  (`src/glad/large-ticks.ts`). Test: `tests/glad/large-ticks.test.ts`.
- `src/rebuild-pptx/rebuild.ts`: a fill painted twice is one shape. Test: `tests/glad/fills.test.ts`.
- `src/rebuild-xlsx/rebuild.ts`, `src/rebuild-xlsx/workbook.ts`: a cell keeps the first link of its
  text (`src/glad/cell-links.ts`). Test: `tests/glad/cell-links.test.ts`.
- `src/rebuild-pptx/rebuild.ts`, `src/rebuild-pptx/text.ts`: links stay links, as in the Word file.
  Test: `tests/glad/slide-links.test.ts`.
- `tests/canvas-rebuild.test.ts`, `tests/links.test.ts`, `tests/rebuild.test.ts`: a saved `<w:p>` has a
  `w14:paraId`, which is our docx-engine's.
- Given up: our wording of the note on repeated headers; upstream's says the same.

### pptx-engine

- `src/hyperlink.ts`, `src/element-action.ts` (`ownCNvPr` exported): an object's link is read from and
  written to its own properties only; the links in its text stay. A zoom's link is on its fallback
  picture. A link on some words is theirs, not their box's. Tests: `tests/run-hyperlink.test.ts`, and
  `script.test.ts` and `zoom.test.ts` in `packages/pptx-artboard/tests/`.
- `src/chartex-build.ts` shares title XML and writes unlabelled observations. `src/index.ts`
  gives those observations workbook rows and keeps linked ends in their runs during replacement.
  Tests in `packages/pptx-ops/tests/glad/ops.test.ts`.

- `src/sections.ts`: `moveSlide` leaves a slide listed without its part where it is. Test:
  `packages/pptx-artboard/tests/save-new-slides.test.ts`.
- `src/index.ts` uses member placement for Ungroup (`tests/ungroup-quarter-turn.test.ts`).
  `src/slide-transfer.ts` and `src/comments.ts` carry reviewers to the copied slide,
  `src/resource-cleanup.ts` detaches comments from removed shapes
  (`tests/glad/slide-copy.test.ts`). `src/animation.ts` prunes missing paragraph targets.

- `src/index.ts`: `mergeSlideFromSource` can replace a slide in its existing part so links and custom shows still reach it. Test in `packages/cli/tests/slides-spec.test.ts`.

- `src/chart-workbook-read.ts` reads shared and inline chart headers through
  `@gladoffice/ooxml-repair/shared-strings` (`tests/chart-points-surface.test.ts`).

- `src/index.ts` exports the chart rebuild kind and data rows for full reads. Test in `packages/cli/tests/slides-spec.test.ts`.
- `src/index.ts` reads the order of the slides once for a whole deck
  (`src/glad/presentation-order.ts`; `tests/glad/parse-memo.test.ts`), and so do
  `src/slide-transfer.ts` and `src/placeholder.ts` for a copy. `src/resource-cleanup.ts` collects slides
  that only a link of a pasted slide brought (`tests/glad/slide-copy.test.ts`). A new picture of a
  section zoom goes to its fallback too (`src/glad/zoom-picture.ts`; `tests/phase5-patch.test.ts`).

The package's entry is `src/glad/index.ts`: upstream's functions, with ours around those that
open, delete a slide or a comment, write a chart or an animation. Beside them stand chart builds
by category and series (`chart-build.ts`), a chart's text (`chart-text.ts`), the workbook a changed
chart keeps (`chart-book.ts`, `chart-cells.ts`), links to a deleted
slide (`slide-links.ts`), the authors of deleted comments (`comment-authors.ts`), the check of
each changed part before a save (`save-check.ts`), the order of a changed slide's children
(`slide-order.ts`).

- `src/index.ts`, `src/chart-insert.ts` keep null series values when rebuilding or transposing a chart
  so gaps stay empty in its cache and workbook. Test in `packages/pptx-ops/tests/glad/ops.test.ts`.
- `src/zip.ts`: attributes in one spelling when a part is read, and prefixes renamed then and not
  when the file is opened, so a part nobody edited keeps its bytes
  (`tests/glad/corpus-save.test.ts`), our zip limits, the checksum for a browser. Tests: `tests/glad/quotes.test.ts`, `tests/glad/single-quoted-attributes.test.ts`,
  `tests/glad/zip-limits.test.ts`, `tests/glad/browser-boundary.test.ts`. GenOffice's names for its
  SmartArt are read as ours, and an edited diagram's parts written so (`src/glad/diagram-ids.ts`,
  `src/dgm-write.ts`). Test: `tests/glad/diagram-ids.test.ts`.
- `src/index.ts`, `src/zip.ts`, `src/parse.ts`, `src/master-edit.ts`: `includeHidden` lets the editor
  read hidden shapes in slides, masters and layouts. Tests: `packages/pptx-artboard/tests/hidden.test.ts`
  and `packages/pptx-artboard/tests/masters.test.ts`.
- `src/parse.ts`, `src/hyperlink.ts`: a group member carries its own XML for the same property
  and link readers as a slide shape (`packages/pptx-artboard/tests/save-group.test.ts`).
- `src/parse.ts`, `src/placeholder.ts`, `src/theme.ts`: the parser that keeps a master's and a
  theme's tree for every slide. Tests: `tests/glad/parse-memo.test.ts`,
  `packages/pptx-artboard/tests/save-parses.test.ts`. In `parse.ts` also a SmartArt node filled with a picture (`tests/glad/diagram-pictures.test.ts`). Test:
  `packages/pptx-artboard/tests/smartart.test.ts`. And a shape's own outline goes over its style's,
  which gives what it does not say (`src/glad/style-outline.ts`). Test:
  `tests/glad/outline-on-style.test.ts`.
- `src/builtin-layouts.ts`, `src/slide-transfer.ts`, `src/layout.ts`, `src/index.ts`: a new master
  or layout gets a number of its own, a part that uses the prefix `r` declares it, a new slide joins
  its neighbour's section, and a pasted master is the deck's own only with the same pictures and
  outside addresses (`src/glad/new-parts.ts`, `src/glad/quotes.ts`). Test: `tests/glad/new-parts.test.ts`.
- `src/index.ts`: `openPptx` can give the main thread back between two slides; a slide that hides
  the master's graphics hides its footers too (`packages/pptx-artboard/tests/background.test.ts`);
  a layout's placeholder without a frame takes its master's, as in `src/layout.ts`
  (`tests/glad/layout-frames.test.ts`); the text of merged cells; a save checks what it writes
  (`tests/glad/save-check.test.ts`), leaves a list of content types nobody edited as it is
  (`tests/content-types-prune.test.ts` has it edited first), and puts a changed slide's children in
  order (`tests/glad/narration-timing.test.ts`); a table that leaves a scaled group has its columns
  and rows scaled (`src/glad/table-scale.ts`). Test: `tests/ungroup-table.test.ts`.
- `src/generate.ts`, `src/index.ts`, `src/media-insert.ts`, `src/table-edit.ts`, `src/theme-apply.ts`,
  `src/animation.ts`: text of the document never reaches `String.replace` as a pattern. Test:
  `tests/glad/replacement-patterns.test.ts`.
- `src/generate.ts`: `show="false"` hides a slide. Test: `tests/glad/hidden-slide.test.ts`.
- `src/animation.ts`: Auto-reverse, and an amount of Spin or Grow/Shrink other than PowerPoint's own,
  keep the effect's bytes. Test: `packages/pptx-artboard/tests/anim-presets.test.ts`.
- `src/animation.ts`: `p:timing` goes before the slide's own extension list, not into `p:cSld` with its
  drawing's, and a narration keeps its one media node. Test: `tests/animation-media.test.ts`.
- `src/animation.ts`: a deleted chart takes its `p:bldGraphic` along. Test:
  `tests/glad/animation-chart-build.test.ts`. Deleting the last animated shape keeps a sound that
  plays on its own. Test: `tests/animation-prune-bounded.test.ts`.
- `src/parse.ts`: a SmartArt's own parts for our tree (`src/glad/diagram-data.ts`), and one laid out
  for want of a drawing in the direction its data and its letters say (`src/glad/mirror-shapes.ts`;
  `package.json` has `platform` for the direction of letters). Test:
  `packages/pptx-artboard/tests/smartart-diagram.test.ts`, also for `src/resource-cleanup.ts`: its
  stored drawing goes with the last data part that names it.
- `src/embedded-fonts.ts`: the letters of a SmartArt's drawing. Test: `tests/embedded-fonts.test.ts`.
- `src/chart.ts`: what a series and a label carry beyond upstream's model (`src/glad/chart-style.ts`),
  and the legend of flat horizontal bars, reversed only beside the plot. Tests:
  `tests/chart-series-legend.test.ts`, where upstream reverses it everywhere, and
  `packages/pptx-render/tests/glad/chart.test.ts`.
- `src/insert.ts`: a picture already in the deck keeps its part's extension. Test:
  `tests/glad/picture-ext.test.ts`.
- `src/index.ts`: a member turned 45 to 135 degrees lies on its side in a group stretched unevenly
  (`src/glad/lying.ts`). Test: `tests/glad/lying.test.ts`. `src/parse.ts`, `src/types.ts`: a picture
  fill keeps what is cut off its sides. Test: `packages/pptx-artboard/tests/smartart.test.ts`.
- `src/page-master.ts`: the notes and handout themes, copies of the deck's, have its pictures. Test:
  `tests/glad/theme-copy.test.ts`.
- `src/font-replace.ts`: the font list a save writes has a fixed order (`check:locale-calls`).
- `src/xml-utils.ts`: a line break in an attribute. Test: `packages/pptx-artboard/tests/save.test.ts`.
  A renamed prefix is renamed in `mc:Ignorable` too (`src/glad/prefix-lists.ts`). Test:
  `tests/glad/prefix-lists.test.ts`.
- `src/chart-insert.ts`, `src/index.ts`, `src/parse.ts`, `src/types.ts`: the mark of a chart that can
  be edited is an extension of its own (`src/glad/chart-mark.ts`), not upstream's alternative text
  `aislides-chart`, which is still read; data labels and the value axis each have a number format.
  Tests: `tests/chart-points-surface.test.ts`, `tests/chartex-insert.test.ts`,
  `tests/group-object-block.test.ts` and `tests/insert-extended.test.ts`, where upstream looks for the
  text, `packages/pptx-ops/tests/glad/ops.test.ts`, `packages/pptx-artboard/tests/chart-books.test.ts`.
- `src/comments.ts`, `src/slide-transfer.ts`: a duplicate uses the same author counter as
  a new comment and renews modern thread ids. Test: `tests/glad/slide-copy.test.ts`.
- `src/index.ts`, `src/slide-transfer.ts`: duplicate, paste and merge copy editable parts
  and reconnect notes (`src/glad/slide-copy.ts`). Insertions follow their section anchor.
  Tests: `tests/glad/slide-copy.test.ts`, `tests/copy-slide-across-decks.test.ts`,
  `tests/ole-insert.test.ts`, `tests/ole-group-member.test.ts`. Unlike upstream, a duplicate
  has its own embedded file. `src/headerfooter.ts` and `src/index.ts` respect `firstSlideNum`,
  as does the check for unchanged settings in pptx-ops (`tests/glad/ops.test.ts` there).
- `src/headerfooter.ts`: only the boxes the settings name are changed, those made in Slides among
  them (`src/glad/footer-boxes.ts`). Test: `packages/pptx-ops/tests/glad/ops.test.ts`.
- `tests/embedded-fonts.test.ts` (its fixture is well-formed here, as a save checks it), `tests/clipboard-quoted-rid.test.ts`, `tests/ole-insert.test.ts`: a part
  is read with its attributes in double quotes (`src/zip.ts`).
- `package.json`: @noble/hashes and fflate stand in for Node's crypto and zlib; esbuild for our tests;
  `sideEffects`, so a bundle leaves out what it does not use.
- `src/index.ts`: single series colours of a chart change also count the series the change adds.
  Test: `packages/pptx-ops/tests/glad/ops.test.ts`.

### pptx-ops

- `src/ops/text-ops.ts` prunes effects when setText shortens a list (`tests/glad/ops.test.ts`).

- `package.json` adds platform for the shared number reader in `src/glad/ops.ts`. Test in `packages/cli/tests/slides-spec.test.ts`.

- `src/ops/executor.ts`: the id told of a new shape on a master or layout is the one a later
  transaction finds. Test: `tests/master-add-element.test.ts`. `src/ops/slide-ops.ts`: `setHidden`
  refuses a value that is not true or false (`tests/set-hidden-op.test.ts`).

`src/glad/ops.ts` registers each op of ours over upstream's, or around it; `src/glad/guide.ts` holds
our words in upstream's prompt files, and its test names each one whose place upstream has changed.

- `src/ops/index.ts`, `src/op-docs.ts`: one import each, and our words on the way in. Tests:
  `tests/glad/ops.test.ts`, `tests/glad/guide.test.ts`.
- `src/ops/insert-ops.ts`: the chart's text, legend and labels for `addChart`. Test:
  `tests/glad/ops.test.ts`.
- `src/ops/slide-ops.ts`: `resolveLayoutPath` is exported. Test: `tests/glad/layout-ops.test.ts`.
- `src/ops/table-ops.ts`: `resolveChart` is exported. Test: `tests/glad/ops.test.ts`.
- `tests/op-docs-sync.test.ts`: our three layout ops have their headings in our guide.
- `tests/set-theme-colors.test.ts`: a colour with spaces around it (trimmed in pptx-engine's
  `src/theme-apply.ts`).
- `src/equation-run.ts`: styled words of an equation in DrawingML (`src/glad/math.ts`), as a slide
  has no Word namespace. Test: `tests/glad/equation.test.ts`.
- `src/ops/executor.ts`, `src/edit-text.ts`: one import and one call each of
  `src/glad/plain-edits.ts`. An op that changes nothing returns before the element gets a creation
  id, so that call stands inside `applyStamped`. Test: `tests/glad/retain-format.test.ts`.
- `tests/connector-group-follow.test.ts`: attributes in double quotes, as in pptx-engine.
- `src/prompts/ops/deck.md`: `findReplace` with an `elementId` needs its `slideIndex`
  (`src/glad/ops.ts`). Test: `tests/glad/ops.test.ts`.
- `src/ops/executor.ts`, `src/prompts/ops/insert.md`: `recolorDeck` changes the whole deck, and
  `addChart` takes `colors` as every other editor does. Tests: `tests/glad/recolor.test.ts`,
  `tests/op-docs-sync.test.ts`.

### pptx-render

The entry is `src/glad/index.ts`: `src/glad/chart.ts` stands around upstream's chart layout.

- `src/build-chart.ts`: `dashArray` is exported, a label's own separator, no more x labels of a
  scatter chart than fit, and room for a line's legend key beside the plot. Test: `tests/glad/chart.test.ts`.
- `src/build-slide.ts`: `show="false"` hides a slide. Test: `tests/glad/hidden-slide.test.ts`.
- `src/build-slide.ts`, `src/render-tree.ts`: the mark of an editable chart is read from the model, as in
  pptx-engine. Test: `tests/chart-layout-parts.test.ts`, where upstream looks for the text.
- `src/coords.ts`: the same rule for a member that lies on its side as in pptx-engine. Test:
  `tests/coords.test.ts`, with cases of ours. `src/fill.ts`, `src/render-tree.ts`: the crop of a picture fill,
  as in pptx-engine.
- `src/image-dpi.ts`: without the `Buffer` import, as it asks for the global itself: Docs opens
  without that package. Test: `tests/image-dpi.test.ts`, `tools/tests/check-web-build-lazy.test.mjs`.
- `src/preset-geometry.ts`: the rounded callout as one outline, and a connector's bends far outside
  its box, at half the way without values of their own. Tests: `tests/glad/callout.test.ts`,
  `tests/connector-geometry.test.ts`, `apps/docs/tests/shape-svg.test.ts`.
- `src/render-tree.ts`: a marker's symbol, and the line and marker of a legend key. Test:
  `tests/glad/chart.test.ts`.
- `src/image-dpi.ts`: no `buffer` import, which `vendorText` adds: the file asks whether there is a
  `Buffer`, and the import put its polyfill into the first open of Docs (docs/spec/quality.md, Budgets).
- `package.json`: `image-dpi` is exported, for packages/docs-core and the CLI; `sideEffects`, as in pptx-engine. `tsconfig.json`: no `baseUrl`,
  which our TypeScript refuses.

### xlsx-gateway

- `src/glad/formula-results.ts` keeps results of external references on save.
  Test: packages/cli/tests/hidden-data.test.ts.

Packages and workbooks are read as XML by our reader (`@gladoffice/ooxml-repair/opc`,
`src/glad/canonical-xml.ts`, `src/glad/xlsx-workbook-xml.ts`): either quote, any prefix, end tags,
comments, any order of attributes. Upstream's patterns miss those files or write them wrongly.
"XML reader" below means that. Tests: `tests/xml-attribute-edits.test.ts`,
`tests/workbook-parts.test.ts`, `tests/canonical-xml.test.ts`, `tests/package-xml-anchors.test.ts`.

- `src/domain/workbook-dsl.ts`: `src/glad/workbook-dsl.ts` takes its place in `package.json`'s
  `exports`, in packages/cli's `paths` and, by `vendorText`, in upstream's modules and tests. It gives
  upstream's ops with our fields and limits and our own ops (`src/glad/dsl-schemas.ts`,
  `dsl-expand.ts`, `dsl-labels.ts`, `copy-range.ts`), in a fixed order, as agents read the schema and
  its errors in it (docs/spec/sheets-agent.md). `protect_sheet` takes no password and `add_image` no
  `placement`, which nothing of ours carries out yet. In upstream's file stay `export`s, the messages
  of its private cell and sheet-name rules, the sort's further keys and three calls of ours (copy
  bounds, copy check, find and replace). An op upstream adds comes in with
  its update; the list in the test fails until its place is chosen.
  Tests: `tests/workbook-dsl-ours.test.ts`, apps/sheets/tests, packages/cli/tests/xlsx-dsl.test.ts.
- `src/domain/in-memory-workbook.ts`: ours plan the ops upstream does not know, a transposed copy and
  a copy of values, compare tab names as Excel does and rename in formulas
  (`src/glad/in-memory-operations.ts`); in upstream's text stay the ids a deleted tab leaves taken, the
  refusal of a new chart series and the column widths under a new chart. Test:
  `tests/in-memory-workbook-ours.test.ts`.
- `src/domain/workbook.types.ts`, `src/shared/edit-schemas.ts`: the same ops' fields and messages.
  Tests: as above.
- `src/domain/sort-range.ts`: more than one sort key; texts in the Region's order
  (`src/glad/text-order.ts`), and the comparator is exported for the grid's own Sort. Test:
  `tests/sort-range.test.ts`. The package list of `src/gateway/xlsx-gateway.ts` (`inventoryXlsx`) has a
  fixed order (`check:locale-calls`).
- `src/domain/pivot-grouping.ts`: a date kept as text is read in the Region's order of day and month
  (`src/glad/short-date-text.ts`). Test: `tests/pivot-region-dates.test.ts`.
- `src/domain/formula-shift.ts`: `shiftFormulaRefs` is ours (`src/glad/formula-shift.ts`), with one
  reader of references (`src/glad/sheet-references.ts`); a range's
  far end stops at the edge of the grid, as in Excel. Test: `tests/formula-shift.test.ts`, where
  upstream expects `#REF!`. The copy parser passes fully relative references to
  `transposeRef` in the same GladOffice module to turn their offsets before checking bounds.
  A quoted sheet name before whole columns or rows is skipped as one: `'Q1 Sales'!B:B` holds no Q1.
  `src/glad/move-references.ts` uses the same shift for transposed conditional formats and validation.
  Tests: `tests/in-memory-workbook-ours.test.ts`, `packages/cli/tests/xlsx-moved-cells.test.ts`.
- `src/gateway/xlsx-gateway.ts`: references that grow with their table (`src/glad/grow-references.ts`). Test:
  `tests/grow-references.test.ts`.
- `src/domain/chart-visual.ts`, `src/shared/edit-schemas.ts`: a chart names its PivotTable, and the cells a
  chart may read are counted once. Test: `apps/sheets/tests/pivot-chart-replot.test.ts`.
- `src/domain/chart-visual.ts`, `src/domain/in-memory-workbook.ts`: `colors` of a new or changed chart
  (`src/glad/chart-colors.ts`). Test: `packages/cli/tests/xlsx-chart-series.test.ts`.
- `src/domain/chart-visual.ts`: a new chart has one size over any column widths. Test:
  `tests/chart-visual-size.test.ts`.
- `src/gateway/xlsx-drawing-add.ts`: which new chart is a PivotChart is decided by ours at the end of
  the save (`src/glad/pivot-charts.ts`), by the PivotTable's name, as a new one has no part yet;
  `c:pivotFmts` stands after the title, where the schema has it. Tests:
  apps/sheets/tests/pivot-chart-save.test.ts, packages/cli/tests/xlsx-pivot-chart.test.ts.
- `src/domain/pivot-engine.ts`, `src/domain/pivot-layout.ts`, `src/gateway/xlsx-pivot-add.ts`: members
  that differ only in case are one, when a PivotTable is made, refreshed and saved
  (`src/glad/pivot-members.ts`). Test: `tests/pivot-members.test.ts`.
- `src/domain/pivot-chart.ts`, `src/domain/pivot-timeline.ts`: a PivotChart names a member by its
  shown text (`src/glad/pivot-members.ts`), and a timeline reads the serials of a workbook that
  counts from 1904. Tests: apps/sheets/tests/pivot-chart.test.ts and pivot-timeline.test.ts.
- `tests/pivot-source-read.test.ts`: a source with a member the layout has not is left to Excel to read.
- `src/domain/pivot-layout.ts`, `src/gateway/xlsx-pivot.ts`, `src/gateway/xlsx-pivot-add.ts`,
  `src/gateway/xlsx-pivot-expand.ts`: the caption row, header texts and number formats as Excel
  writes them; XML reader; a source read in one pass; a refresh names its pivot, as two can share
  a cache; a source that is a table's name is kept (`sourceName`) and may be rewritten; a source in another workbook is none of this one
  (`src/glad/pivot-cache-source.ts`), and a lost field is not saved as blanks (`losesField`,
  `src/glad/pivot-definition.ts`; both `tests/pivot-table-source.test.ts`). The source's part, the list of caches, the number formats and the PivotTable of a cache, found by
  relationship wherever it is stored, are ours
  (`src/glad/pivot-parts.ts`). Tests: `tests/pivot-layout-excel.test.ts`, `tests/pivot-relayout-roundtrip.test.ts`,
  apps/sheets/tests/xlsx-pivot-add.test.ts and xlsx-pivot-expand.test.ts.
- `src/gateway/xlsx-gateway.ts`, `src/gateway/xlsx-pivot-add.ts`: shared and inline strings are read by
  `@gladoffice/ooxml-repair/shared-strings`: empty items count, a reading above the letters does not. Test:
  `tests/shared-strings.test.ts`.
- `src/gateway/xlsx-gateway.ts`: the save calls ours at fixed places (`src/glad/save-hooks.ts`): its source reads
  the parts in one spelling (`src/glad/save-parts.ts`), renames and long lists come first, blocks and pivots
  before each move of lines, table headers after the cells, and last what the save made unreachable
  goes (`src/glad/drop-deleted.ts`), compared, where a sheet was copied, with the copy before any edit.
  All it takes from us comes by `src/glad/for-gateway.ts`. In upstream's text stay the parts found by
  their relationships and not by their file names, table growth, moved notes, kept formula results
  and untouched parts kept byte for byte. Tests: `tests/save-ours.test.ts`,
  `tests/non-value-saves.test.ts`, `tests/formula-results.test.ts`, `tests/self-closing-cell-patch.test.ts`,
  `tests/deleted-content.test.ts`, `tests/cell-copies.test.ts`, apps/sheets/tests/deleted-content-save.test.ts.
- `src/gateway/xlsx-gateway.ts`: the cell writer passes the original shared string index or inline XML
  to `src/glad/pronunciation.ts` so text edits keep readings on unchanged letters. Tests:
  `tests/shared-strings.test.ts`, packages/cli/tests/xlsx-phonetic.test.ts.
- `src/gateway/xlsx-gateway.ts`: ours run instead of upstream's patch of a cell and of a formula's result
  (`src/glad/formula-cells.ts`), its lookup of a sheet's part and its new styles and metadata parts
  (`src/glad/save-parts.ts`), its new sheets (`src/glad/added-sheets.ts`), its recalculation flag
  (`src/glad/full-calc.ts`), its reader of cells alone (`src/glad/basic-workbook.ts`, where the CLI's reader of a
  few parts is too) and, in its plan of sheets, its renames, which find an empty list
  (`src/glad/sheet-renames.ts` has done them). Tests: `tests/save-ours.test.ts`, `tests/workbook-parts.test.ts`,
  `tests/xml-attribute-edits.test.ts`, apps/sheets/tests/xlsx-entry-names.test.ts.
- `src/gateway/xlsx-gateway.ts`, `src/gateway/xlsx-sheets.ts`: blocks, sorts, inserted and deleted
  cells move in the file, in the order of the edits over all sheets, also through a sheet made and
  deleted meanwhile (`src/glad/move-cells.ts`, `src/glad/sheet-positions.ts`). A new table column
  finds its header by its id once all have moved. Tests: `tests/move-cells.test.ts`,
  `tests/table-headers.test.ts`.
- `src/gateway/xlsx-gateway.ts`: the area a PivotTable reads goes with rows inserted in it, where upstream
  refuses the save (`movePivotSources` in `src/glad/save-parts.ts`, `src/glad/pivot-sources.ts`). Test:
  `tests/structural-pivot-source.test.ts`, where upstream expects the refusal.
- `src/gateway/xlsx-gateway.ts`, `src/gateway/xlsx-pivot.ts`: the PivotTables a save deletes go first, in a
  save of their own (`src/glad/pivot-remove.ts`). `src/gateway/xlsx-slicer.ts`: the frame of a slicer is
  found by its name as the file writes it (`R&amp;D`). Tests: `tests/pivot-remove.test.ts`,
  `packages/cli/tests/xlsx-trial-ops.test.ts`.
- `src/gateway/xlsx-gateway.ts`: a table of a copied sheet that grew is found by the name the copy
  gave it (`copiedTableNames`); tests: apps/sheets/tests/table-growth.test.ts (`typing on a duplicate
grows only its table`).
- `src/gateway/xlsx-sheet-clone.ts`: a copy's sparklines, linked text boxes and filtered charts read the
  copy; what cannot be copied is told before the copy (`src/glad/sheet-copy.ts`). Test: `tests/sheet-copy.test.ts`.
- `showDataAs` of a pivot op (`src/glad/dsl-schemas.ts`): only the modes `dataField@showDataAs` can hold
  (`src/glad/pivot-show-as.ts`); goes when upstream writes the others as Excel does.
- `src/gateway/xlsx-structure.ts`: ours run instead of upstream's movers of references and ranged
  elements (`src/glad/structure.ts`), and the editor uses them too (`src/glad/move-references.ts`,
  `src/glad/move-sheet.ts`, `src/glad/formula-locations.ts`): deleted cells become `#REF!` in place of a refused save, every
  place that holds a position follows, a table's filter and sort too. `shiftFormulaText` is not
  exported, as only idle functions use it. Deleted: `remapInsertionRecords`, as a new table column is
  found by its id. Tests: `tests/move-sheet.test.ts`, `tests/move-save.test.ts`,
  `tests/structure-ours.test.ts`, `tests/structural-deleted-references.test.ts`, `tests/structural-shared-group-cut.test.ts`,
  `tests/structural-cross-sheet.test.ts`, `tests/structural-pivot-source.test.ts` and
  `tests/table-headers.test.ts`.
- `src/gateway/xlsx-structure.ts`, `src/gateway/xlsx-filter.ts`, `src/gateway/xlsx-hyperlinks.ts`,
  `src/gateway/xlsx-defined-names.ts`: rows, merges, links and names take one pass for all their
  changes (`src/glad/batched-ops.ts`), as a save has no count limit. Test: `tests/batched-ops.test.ts`.
- `src/gateway/xlsx-sheets.ts`, `src/gateway/xlsx-gateway.ts` (`formulaXml`),
  `src/gateway/xlsx-cf.ts` (`element`), `src/gateway/xlsx-defined-names.ts`,
  `src/gateway/xlsx-pivot-add.ts` and `src/gateway/xlsx-pivot-expand.ts` (`longText`),
  `src/shared/edit-schemas.ts` (chart texts), `src/glad/dsl-schemas.ts`: Excel's
  limits (`src/glad/excel-limits.ts`). Test: `tests/excel-limits.test.ts`.
- `src/gateway/xlsx-sheets.ts`, `src/gateway/xlsx-gateway.ts` (`replaceSheetName`): ours run instead of
  upstream's readers and writers of the sheet list, relationships and content types
  (`src/glad/sheet-list.ts`, `src/glad/sheet-references.ts`; XML reader). A copied sheet takes its
  names of its own along where the editor does not model them. Tests: `tests/sheet-list-ours.test.ts`,
  `tests/workbook-parts.test.ts`, apps/sheets/tests/xlsx-sheets.test.ts, sheet-rename-references.test.ts
  and workbook-xml-writers.test.ts.
- `src/gateway/xlsx-hyperlinks.ts`, `src/gateway/xlsx-namespace.ts`, `src/gateway/xlsx-defined-names.ts`,
  `src/gateway/xlsx-protection.ts`: ours run instead of upstream's writers (`src/glad/sheet-parts.ts`,
  `src/glad/workbook-protection.ts`; XML reader): any prefix, strict files, names the editor does not model kept by their sheet; a
  password beside protection that is off goes. Tests: `tests/sheet-list-ours.test.ts`, `tests/idle-password.test.ts`, `tests/xml-attribute-edits.test.ts`,
  apps/sheets/tests/scoped-names-save.test.ts and xlsx-prefixed-namespace.test.ts.
- `src/gateway/xlsx-page-setup.ts`: ours run for the print names (`src/glad/page-setup.ts`; XML reader);
  the settings of a saved custom view stay; the tab's colour. Tests: `tests/feature-parts-ours.test.ts`,
  apps/sheets/tests/xlsx-page-setup.test.ts. `src/gateway/xlsx-table-add.ts`: XML reader.
- `src/gateway/xlsx-notes.ts`: notes follow moved cells and keep their box, and their fonts until they
  are edited (`src/glad/move-notes.ts`), threads go or become notes before upstream's writer sees them
  (`src/glad/threads.ts`); the notes' own drawing beside a header's; strict files; relationships and content types by
  ours (`src/glad/note-parts.ts`; XML reader). Tests: `tests/threads-removed.test.ts`,
  `tests/feature-parts-ours.test.ts`.
- `tests/threaded-comments-sync.test.ts`: a note without a thread's id is an ordinary note, never an
  edit in its writer's name.
- `src/gateway/xlsx-drawing-add.ts`, `src/gateway/xlsx-drawing-edit.ts`: new visuals get a creation id, and
  the reader and writer share the anchor pattern in `src/glad/visual-ids.ts`. A shape's text and a picture's
  source (`src/glad/shape-content.ts`); the relationships and content types of every added part are
  written by ours (`src/glad/package-parts.ts`; XML reader). Tests: `tests/xlsx-drawing-shape-edit.test.ts`,
  `tests/picture-replacement.test.ts`, `tests/feature-parts-ours.test.ts`.
- `src/gateway/xlsx-drawing-add.ts`, `src/gateway/xlsx-drawing-edit.ts`: alternative text and the
  decorative mark (`@gladoffice/ooxml-repair/alt-text`). Test: `packages/cli/tests/sheet-accessibility.test.ts`.
- `src/gateway/xlsx-drawing-add.ts` (`resolveRelTarget`): a `..` above the root is dropped, as
  LibreOffice's files need. Test: apps/sheets/tests/xlsx-sheets.test.ts.
- `src/gateway/xlsx-chart.ts`: calls our chart writers for axis units, secondary axes and trendlines
  (`src/glad/chart-patch.ts`), moves a legend with its look, keeps an axis title's look when its
  words change (`src/glad/chart-titles.ts`), and
  `src/glad/chart-labels.ts` where the type or stacking changes. Test: `tests/chart-labels.test.ts`.
- `src/gateway/xlsx-chart.ts`, `src/gateway/xlsx-drawing-add.ts`, `src/domain/chart-visual.ts`,
  `src/shared/edit-schemas.ts`: a series' error bars and trendlines (`src/glad/chart-statistics.ts`).
  Test: `tests/glad/chart-statistics.test.ts`.
- `src/gateway/xlsx-chart.ts`, `src/gateway/xlsx-drawing-add.ts`, `src/domain/chart-visual.ts`,
  `src/shared/edit-schemas.ts`: a blank cell of a chart has no point in the file
  (`src/glad/chart-values.ts`); `setSeriesData` edits a bubble series as a scatter one. Test:
  `tests/chart-values.test.ts`.
- `src/shared/edit-schemas.ts` (`drawingAnchorSchema`): an anchor carries `editAs`, for
  pictures that do not size with the cells. Test: `apps/sheets/tests/kept-visual-size.test.ts`.
- `src/gateway/xlsx-cf.ts`: a date rule carries Excel's formula (`src/glad/date-rule.ts`). Test:
  `apps/sheets/tests/xlsx-cf.test.ts`.
- `src/gateway/xlsx-cf.ts`, `src/gateway/xlsx-dv.ts`: rules of a range replaced alone; formula
  thresholds without `=`; XML reader. Test: `tests/cf-threshold-finite.test.ts`.
- `src/gateway/xlsx-cf.ts`, `src/gateway/xlsx-dv.ts`: upstream rewrites every format of a sheet and
  refuses the save for an extended data bar; ours writes the edited ones only, in place, and the
  formulas for the cell Excel counts from (`src/glad/cf-rules.ts`, `src/glad/file-formats.ts`,
  `src/glad/format-origin.ts`), and a data bar with its x14 half (`src/glad/data-bar.ts`), found by
  its id however that is written (`src/glad/linked-ids.ts`).
  Test: `tests/file-formats.test.ts`.
- `src/gateway/xlsx-dv.ts` exposes its x14 writer so cuts and copies can append validations
  without losing existing entries. Test: `packages/cli/tests/xlsx-moved-cells.test.ts`.
- `src/gateway/xlsx-dv.ts` (`appendDvRules`, `survivingX14Entries`): partial edits cut cells out of
  both forms of validation with `src/glad/move-references.ts`. Test: `packages/cli/tests/xlsx-gateway-ops.test.ts`.
- `src/gateway/xlsx-dv.ts` (`prepareRule`), `src/glad/dsl-schemas.ts`: a list typed in Univer's
  panel, which is JSON there, is written as Excel's own (`src/glad/dv-list.ts`), one of several
  choices for a cell too; `src/glad/repair-lists.ts`, called by `src/gateway/xlsx-gateway.ts` before its edits,
  mends the lists older versions wrote. Test: `apps/sheets/tests/validation-list-save.test.ts`.
- `src/gateway/xlsx-pivot.ts` gives a PivotTable's name; `src/gateway/xlsx-sheet-clone.ts` keeps a
  copy's tables off the names of the tables the save adds. Test: `apps/sheets/tests/workbook-names.test.ts`.
- `src/glad/move-cells.ts` and `src/glad/move-sheet.ts` distinguish local copies from transfers.
  `src/glad/move-references.ts` shares rule resizing on copy and the sheet reference check on cut
  with the grid. Tests: `packages/cli/tests/xlsx-moved-cells.test.ts`, `apps/sheets/tests/table-paste.test.ts`.
- `src/glad/file-formats.ts` and `src/glad/move-sheet.ts` save each part of a split data bar
  with its original Excel settings and its own priority and linked id. Test: `apps/sheets/tests/format-file.test.ts`.
- The writers of links, validation, conditional formats, notes, drawings, page setup, merges, filters
  (`src/gateway/xlsx-filter.ts`), the dimension and `src/gateway/xlsx-sparkline.ts`: a new element is
  placed by `src/glad/sheet-children.ts`, not before the first tag of a list found anywhere in the text;
  `src/gateway/xlsx-table-add.ts` asks it for the sheet's own filter. Test: `tests/sheet-children.test.ts`.
- `src/gateway/xlsx-table-add.ts`, `src/gateway/xlsx-gateway.ts`: a new table names its calculated
  columns (`src/glad/calculated-columns.ts`) and may have rows inserted in the same save
  (`apps/sheets/tests/xlsx-table-add.test.ts`, `table-lines.test.ts`).
- `src/gateway/xlsx-filter.ts`: a filter written over the same cells keeps the sort and the hidden
  buttons (`src/glad/filter-parts.ts`), and a column can say its criterion as the file does. Test: `apps/sheets/tests/filter-kept-criteria.test.ts`.
- `src/gateway/xlsx-table-edit.ts`, `src/gateway/xlsx-table-add.ts`: a Strict workbook's tables are
  found too (`isRelationshipType`), and `src/gateway/xlsx-gateway.ts` refuses a sheet's filter where a
  table is not found. Test: `tests/table-filter-persist.test.ts`.
- `src/gateway/xlsx-gateway.ts`, `src/gateway/xlsx-structure.ts`: a written header cell renames its
  table column and the formulas that name it (`src/glad/table-headers.ts`). Test:
  `tests/table-headers.test.ts`.
- `src/gateway/xlsx-gateway.ts` (`formulaXml`, `decodeFormulaText`), `src/gateway/xlsx-escapes.ts`:
  formula text carries the cell text's `_xHHHH_` escapes. Test: `tests/formula-escapes.test.ts`.
- `src/gateway/xlsx-gateway.ts`, `src/gateway/xlsx-sheets.ts`: a sheet with a table that formulas
  read may be deleted, and they read `#REF!` (`src/glad/sheet-renames.ts`); a typed `Items[@Cost]`
  gets the form a file may have (`src/glad/table-references.ts`). Tests:
  `tests/table-references.test.ts`, `apps/sheets/tests/xlsx-sheets.test.ts`.
- `vitest.config.ts`: checks the order of the elements of every sheet a test saves
  (`tests/sheet-order.ts`).
- `src/gateway/xlsx-styles.ts`: distributed alignment. `src/gateway/xlsx-theme.ts`: a `$` in a theme's
  name is text.
- `src/gateway/csv-import.ts`: `sep=` before a CR alone; a CR in a quoted field can stay. Test:
  `tests/csv-delimiters.test.ts`.
- `src/domain/formula-shift.ts` (`splitFormulaForRewrite`): a double quote in a quoted sheet's name
  opens no text. Test: `tests/formula-shift.test.ts`.
- `src/domain/workbook.types.ts`, `src/domain/in-memory-workbook.ts`, `src/gateway/xlsx-gateway.ts`: a
  cell says whether its value is an error, so a copy of a typed `#N/A` stays one. Test:
  `packages/cli/tests/xlsx-moved-cells.test.ts`.
- `src/gateway/future-functions.ts`: the REGEX functions, and which formulas spill
  (`src/glad/spill-rule.ts`).
- `package.json`, `src/gateway/xlsx-sheet-clone.ts`, `src/gateway/xlsx-default-styles.ts`: Node through
  `#node` (`src/glad/node.ts`, `src/glad/node-browser.ts`), as we run in a browser.
- Upstream's tests that expect another result: `tests/pivot-show-values-as.test.ts` (our caption row),
  `tests/read-basic-workbook-dangling-sheet.test.ts` (another message),
  `tests/read-sheet-rows.test.ts` (a package needs its `_rels/.rels`),
  `tests/structural-shared-group-cut.test.ts` (an unchanged formula keeps its `&quot;`),
  `tests/sheet-protection.test.ts` (more time for 200,000 digests).

### docx-engine

- `src/patch.ts`: one call into `src/glad/table-cards.ts`, which adds the style of a table style card that a
  saved table names. Test: `apps/docs/tests/table-style-place.test.ts`.
- `src/parse.ts`, `src/types.ts`: the picture or texture behind every page (`src/glad/page-picture.ts`).
  Test: `tests/page-picture.test.ts`. `src/parse-fields.ts`: a document property without a value is an
  empty line. Test: `tests/field-display.test.ts`.
- `src/zip-load.ts`, `src/parse.ts`: one call each into `src/glad/cut-lists.ts`, for a list part that ends in
  the middle. Test: `tests/glad/cut-lists.test.ts`.
- `src/parse.ts`, `src/parse-props.ts`, `src/types.ts`, `src/generate.ts`: carry partial and
  multi-paragraph bookmarks as run boundaries so edits keep their text and original ids.
  Test: apps/docs/tests/bookmark-ranges.test.ts.
- `src/generate.ts`: a new floating table's place by keyword. Test: `apps/docs/tests/table-ops-wave.test.ts`.
- `src/generate.ts`, `src/patch.ts`, `src/types.ts`: a new picture's crop, and what its place aligns to. Test:
  `apps/docs/tests/copied-picture.test.ts`. `src/parse.ts`: a field without a result has the format of its
  code. Test: `apps/docs/tests/empty-fields.test.ts`.
- `src/parse-package.ts`, `src/patch.ts`: the levels a list has of its own go with a restart, and a
  changed level reaches them; `src/generate.ts`, `src/types.ts`: a number taken away stays away where
  the style has one. Test: `apps/docs/tests/coverage-d-numbering.test.ts`.
- `src/parse.ts`, `src/glad/link-atoms.ts`, `src/glad/model.ts`, `src/glad/notes.ts`: resolve note
  links in their own part and carry picture click destinations to export.
  Test: packages/cli/tests/docx-html.test.ts.

- `src/glad/replace-text.ts` tells merge when a text box is the fallback copy, so it counts once.
  Test: packages/cli/tests/merge.test.ts.

Our fields on upstream's interfaces stand in `src/glad/model.ts`. Where no test is named, it is in
`tests/glad/upstream-corrections.test.ts`. What a save must keep is in
docs/spec/docs-source-roundtrip.md, what the page must show in docs/spec/docs-word-fidelity.md.

- `src/generate.ts`: a checkbox wraps its symbol run so its state and glyph both survive edits
  (`packages/docs-core/tests/docx-data-binding.test.ts`, `Docs edits keep symbols inside and outside check boxes`).
- `src/patch.ts`, `src/generate.ts`: the save passes its hyperlink allocator to tables and text
  boxes from PDF (`packages/pdf2docx/tests/glad/word-links.test.ts`).
- `src/parse.ts`: calls into `src/glad/` for whole-block revisions (`tests/block-revision-xml.test.ts`),
  field code kept as read (`tests/fields-set-symbol.test.ts`, `tests/citation-notes.test.ts`), inline
  content controls (`tests/inline-sdt.test.ts`), the lines, boxes and pictures of headers
  (`tests/hf-paragraphs.test.ts`), a phonetic guide in a header line
  and a text box (`apps/docs/tests/hf-editor.test.ts`, `apps/docs/tests/textbox-edit.test.ts`), hidden drawings, canvases and side wrap
  (`tests/drawing-shapes-fidelity.test.ts`), text beside charts and SmartArt
  (`tests/anchored-drawing-text.test.ts`), linked pictures as a placeholder
  (`tests/linked-image.test.ts`), our equation converter (`tests/math-display.test.ts`), page paper
  (`tests/sections.test.ts`), the link around an equation, note mark or field, and the grid space
  after a short row, what an export leaves out of a note, and a note marked in a field's result
  (`tests/notes.test.ts`, `apps/docs/tests/citation-fields.test.ts`), and words in the run of a note mark
  (`tests/vml-line-roundtrip.test.ts`). `src/glad/vml-line.ts` runs instead of `vmlFloatingRule`
  (`tests/vml-body-shapes.test.ts`). In its lines: a picture deleted
  with the words beside it (`tests/block-revision-xml.test.ts`); text after a picture in its run read
  after it (`tests/hf-paragraphs.test.ts`); a field's end without its begin is a mark
  where it stands, and a result only part of which is a tracked change keeps the revision of each run
  (`apps/docs/tests/field-guard.test.ts`); a form field in a header
  (`apps/docs/tests/field-comment-roundtrip.test.ts`); a field without a result is a run without text that holds the
  field as read (`tests/merge-field.test.ts`, `tests/citation-fields.test.ts`,
  `tests/field-eq-result.test.ts`, `tests/mail-merge-main-document.test.ts`,
  `tests/field-chars-one-run.test.ts`); a colour read from the run's fill marked as read, conditions of a table style that switch bold or a colour
  off (`tests/table-style-cond-off.test.ts`), a row's own cell margins
  (`tests/row-cell-margin-exception.test.ts`), and colours that are no colour
  (`tests/colour-attributes.test.ts`).
- `src/patch.ts`: calls into `src/glad/` for field boundaries after block deletion (`packages/cli/tests/docx-whole-blocks.test.ts`), edited paragraphs, pictures, ids, header parts, notes and
  comments (`tests/para-id.test.ts`, `tests/hf-unlink-copy.test.ts`, `tests/notes.test.ts`,
  `tests/comments.test.ts`, `tests/svg-image.test.ts`), and for a copied chart with data of its own
  (`packages/docs-core/tests/chart-copy.test.ts`). In its lines: a relationship id written `r:id`,
  a section without a page size, a header reference written as an element pair
  (`tests/watermark-spec.test.ts`, `tests/hf-reference-quote-forms.test.ts`).
- `src/parse.ts`: the old properties of a tracked paragraph change are read with the direction of the
  style they name, as left and right turn with it; an argument inside the reader, so it cannot stand
  beside it. Test: `apps/docs/tests/tracked-rest.test.ts`, a rejected change in a right-to-left paragraph.
- `src/parse.ts`, `src/generate.ts`, `src/types.ts`: a tracked paragraph change reads and writes the old outline level
  as the paragraph's own. Test: `apps/docs/tests/tracked-rest.test.ts`, a rejected outline level.
- `src/parse.ts`: a run with a tracked format change also carries itself with the whole old format
  (`was`), read by the run reader itself, so it cannot stand beside it. Test:
  `apps/docs/tests/tracked-splits.test.ts`, a rejected change gives the old run properties.
- `src/parse.ts`, `src/patch.ts`: one call each into `src/glad/comment-times.ts`, for the true time of
  a comment; a new comment with one brings `commentsExtended.xml` too. Test: `tests/glad/comment-times.test.ts`.
- `src/generate.ts`: calls into `src/glad/` for runs with markup around them, cells (including the opened paragraphs of edited lines,
  `apps/docs/tests/nested-table-edit.test.ts`), what a cell of a
  table written again holds (`tests/glad/cell-content.test.ts`), kept rows, box content, a turned picture's room and paragraph settings from a clipboard
  (`tests/ppr-attribute-escaping.test.ts`, `tests/tracked-properties.test.ts`). In its lines: `w:jc` put
  in schema order, comments and white space in tags (`tests/image-edit.test.ts`,
  `tests/hostile-input.test.ts`), a list's second and third level
  (`tests/numbering-defs.test.ts`), `w:em` escaped, `w:bidiVisual` of a new or copied table
  (`apps/docs/tests/table-trailing-paragraph.test.ts`, `apps/docs/tests/own-copy-paste.test.ts`),
  a `w:hAnsi` that stands alone kept (`apps/docs/tests/inline-kept.test.ts`), the direction of a
  paragraph in a cell (`apps/docs/tests/control-cell.test.ts`), one range around moved text that was changed since,
  a picture's left written, as its style may centre it, and its side in a right-to-left paragraph
  (`tests/image-edit.test.ts`), and a tracked change of the table's columns kept
  (`tests/block-revision-xml.test.ts`).
- `src/parse.ts`, `src/parse-styles.ts`, `src/resolve-props.ts`, `src/generate.ts`: indents in characters and spacing in lines
  (`src/glad/line-units.ts`). Tests: `tests/char-line-units.test.ts`, `tests/char-unit-indents.test.ts`,
  where an unchanged first line stays in characters.
- `src/parse.ts`, `src/patch.ts`: SmartArt read as a tree, and written, with the document's theme
  colours (`src/glad/diagram-parts.ts`). Tests: `tests/smartart-outline.test.ts`,
  `packages/docs-core/tests/smartart-docs.test.ts`.
- `src/parse.ts`, `src/equation-number-fields.ts`: the MathType reader loads on use
  (`src/glad/ole-equations.ts`). Test: `tests/glad/ole-equations.test.ts`.
- `src/section.ts`: a section's tracked older copy is neither read nor changed; A4 is the page of a
  section without one. Test: `tests/sections.test.ts`.
- `src/parse-sdt.ts`: a control nested in a control, and tracked tables in one. Test: `tests/sdt.test.ts`.
- `src/parse-xml-text.ts`, `src/xml-utils.ts`: references decoded once, characters XML does not allow,
  line breaks in attributes, a colour that is no colour. Tests: `tests/entity-decoding.test.ts`,
  `tests/xml-attr-escape.test.ts`, `tests/colour-attributes.test.ts`.
- `src/blank.ts`, `src/doc-properties.ts`: three styles of our gallery, any page size, settings always
  written, our name as the application, headings bold in right-to-left text too. Test:
  `tests/blank-template.test.ts`.
- `src/chart.ts`, `src/types.ts`: the own colours of a new chart's series and slices
  (`src/glad/chart-fills.ts`); a line's colour is its stroke before its fill. Test:
  `tests/chart-insert.test.ts`.
- `src/chart.ts`: colours of the chart area and title, labels off, a workbook that inflates past the
  limits, changes to chart cells and table names at the chart’s own references
  (`src/glad/chart-workbook.ts`), a chart of the 2014
  extension marked as shown only, bar gap and overlap, and the chart's own text under that of its
  titles, axes, legend, labels and table. Tests: `tests/chart-insert.test.ts`, `tests/glad/chart-text.test.ts`,
  `tests/glad/chart-workbook.test.ts`, `tests/chart-workbook-bomb.test.ts`, `apps/docs/tests/ai-chart-tools.test.ts`.
- `src/parse-block-passes.ts`: the order of a drawing at the base. Test: `tests/drawing-shapes-fidelity.test.ts`.
- `src/parse.ts`, `src/parse-styles.ts`, `src/generate.ts`, `src/types.ts`: paragraph frames
  (`w:framePr`) where Word puts them, a style's attributes filled in (`src/glad/para-frames.ts`), and
  shapes placed in their table cell. Tests: `tests/body-frames.test.ts`,
  `tests/para-frame-flow.test.ts`, `tests/drawing-shapes-fidelity.test.ts`.
- `src/parse-drawing-geometry.ts`, `src/parse-vml.ts`: connectors with their own bends, flips and
  arrowheads, and the dashes of a VML stroke (`src/glad/vml-dash.ts`). Tests:
  `tests/drawing-shapes-fidelity.test.ts`, `tests/vml-shape-svg.test.ts`.
- `src/parse-drawing-geometry.ts`, `src/parse-vml.ts`, `src/watermark.ts`: line strokes, and WordArt
  as painted. Tests: `tests/drawing-shapes-fidelity.test.ts`, `tests/watermark-paint.test.ts`.
- `src/parse-props.ts`, `src/parse.ts`: a caption that shares its paragraph with a picture is an ordinary
  paragraph. Tests: `tests/content-loss-pic-caption-cell-math.test.ts`,
  `apps/docs/tests/tracked-splits.test.ts`.
- `src/parse-vml.ts`, `src/parse-drawing-geometry.ts`, `src/parse.ts`: the outline of VML shape types, filled
  arrowheads, right-to-left paragraphs of text boxes by the document's default. Tests: `tests/vml-shape-svg.test.ts`,
  `tests/wordart-vml.test.ts`.
- `src/eq-field.ts`, `src/parse-fields.ts`, `src/types.ts`: the older formats' Phonetic Guide (an EQ field), and an
  unfilled form field as an empty line. Tests: `tests/eq-layout.test.ts`, `tests/field-display.test.ts`.
- `src/parse.ts`, `src/types.ts`, `src/generate.ts`: the cell margins a table style gives are told from the
  cell's own, and a new table is saved with its rows per band. Test: `apps/docs/tests/table-style-place.test.ts`.
- `src/parse.ts`, `src/types.ts`: what a header or footer line's style says of its characters
  (`src/glad/hf-style-runs.ts`). Test: `tests/hf-header-style.test.ts`.
- `src/generate.ts`: a restyled paragraph keeps its other properties, a rewritten row its cells' own shading,
  borders and widths (`src/glad/cell.ts`). Tests: `apps/docs/tests/edited-paragraph.test.ts`,
  `apps/docs/tests/section-layout-edited-block-save.test.ts`.
- `src/parse-fields.ts`, `src/parse-props.ts`, `src/eq-field.ts`: SET and SYMBOL results, the fields of
  every reference manager, positional tabs and controls as runs of their own, `zh-Hant-TW`. Tests:
  `tests/fields-set-symbol.test.ts`, `tests/citation-notes.test.ts`, `tests/inline-sdt.test.ts`.
- `src/table-style-cells.ts`: the first condition that says so switches bold or a colour on or off,
  and gives the cell's paragraphs their side (`styleAlign`). Tests:
  `tests/table-style-cond-off.test.ts`, `tests/table-style-cells.test.ts`.
- `src/parse-styles.ts`: Word's own defaults without `w:docDefaults`; bold and colour switched off;
  the paragraph side and spacing of a row band. Tests: `tests/table-style.test.ts`,
  `tests/built-in-doc-defaults.test.ts`, `tests/table-style-cond-off.test.ts`.
- `src/resolve-props.ts`: `w:numId` 0 takes the list's indent away too.
- `src/sources.ts`: a corporate author ends with a stop in an APA bibliography, and its caller gives
  the order of the authors (`check:locale-calls`).
- `src/style-upsert.ts`: shading and gallery order of a style. Test: `tests/built-in-style-upsert.test.ts`.
- `src/text-patch.ts`: a changed number of paragraphs. Test: `tests/text-patch.test.ts`.
- `src/metafile.ts`, `src/tiff.ts`: limits before the decoders. Test: `tests/tiff-dims.test.ts`.
- `src/notes.ts`, `src/parse.ts`, `src/types.ts`, `src/patch.ts`: reserve separator ids on
  insertion and repair colliding references on save. Test: `tests/notes.test.ts`.
- `src/notes.ts`: the indent of a note, a field without a result at its start, and right-to-left text
  marked as such; `package.json` has `platform` for the direction of letters. Tests:
  `tests/note-styles.test.ts`, `tests/run-sides.test.ts`. Separator lines and inline picture heights
  for pagination (`apps/docs/tests/document-runtime.test.ts`).
- `src/list-markers.ts`: Arabic letters as numbers. Test: `tests/numbering-defs.test.ts`.
- `src/compare.ts`: a field without a result taken from the other document leaves nothing.
- `src/resource-cleanup.ts`: its readers of relationships exported for `src/glad/unreachable.ts`, which
  takes out what a save left without a reference (one call in `src/patch.ts`). Tests: `tests/replace-image-vml.test.ts`, `tests/glad/unreachable.test.ts`.
- `src/run-picture.ts`: turned and resized in one step. Test: `tests/image-edit.test.ts`.
- `src/revision-xml.ts`: a table that loses its last row goes; a rejected property change writes the old
  properties in front of a marker that stays, and the marker once. Test: `tests/glad/upstream-corrections.test.ts`; its walk
  over the elements is exported for `src/glad/replace-text.ts` (`tests/replace-outside.test.ts`).
- `src/media-reduce.ts`: the pictures of a plan have a fixed order (`check:locale-calls`).
- `src/blank.ts`, `src/chart.ts`: JSZip loads with the first zip they write or patch, and
  `src/index.ts`: the small helpers Docs' first open calls come from `src/glad/page-helpers.ts`
  (docs/spec/quality.md, What Docs loads only on use). Test: `apps/web/tests/engine-slices.test.ts`.
- `src/index.ts`, `src/types.ts`: our exports, and fields inside upstream's nested types.
- `src/zip-load.ts` (beside the call above), `tests/roundtrip.test.ts`: only line breaks, which `bun run format:check` asks for.
- `tests/compare-leftovers.test.ts`, `tests/compare-merged-columns.test.ts`,
  `tests/compare.test.ts`: a changed table is its old rows deleted and its new rows inserted, as
  Word writes it, not one wrapper around the table (docs/spec/docs-source-roundtrip.md).
- `tests/out-of-body-revisions.test.ts`: a header line beside an edit keeps the file's own bytes.
- `tests/protected-text-edit.test.ts`: the text of a caption is compared, not dealt out by length
  (`src/glad/field-text.ts`), so a letter that stays keeps its run.
  Test: `apps/docs/tests/field-paragraph-text.test.ts`.
- `tests/blank-template.test.ts`, `tests/bugfix-regressions.test.ts`,
  `tests/built-in-doc-defaults.test.ts`, `tests/caption-number-format.test.ts`,
  `tests/chart-insert.test.ts`, `tests/chart-parse-model.test.ts`, `tests/comments.test.ts`,
  `tests/content-loss-pic-caption-cell-math.test.ts`, `tests/deep-nested-table.test.ts`,
  `tests/drawing-docpr-id.test.ts`, `tests/entity-decoding.test.ts`, `tests/field-display.test.ts`,
  `tests/font-settings.test.ts`, `tests/header-footer-rich.test.ts`,
  `tests/header-footer-textbox.test.ts`, `tests/helpers/build-docx.ts`,
  `tests/hf-anchored-textbox.test.ts`, `tests/hf-cell-rewrite.test.ts`,
  `tests/hf-deleted-content.test.ts`, `tests/hf-field-results.test.ts`, `tests/hf-images.test.ts`,
  `tests/hf-picture-edit.test.ts`, `tests/hf-picture-empty-rels.test.ts`,
  `tests/hf-picture-links.test.ts`,
  `tests/hf-reference-quote-forms.test.ts`, `tests/hf-strip-rows.test.ts`,
  `tests/hf-variants.test.ts`, `tests/hostile-input.test.ts`, `tests/image-edit.test.ts`,
  `tests/image-wrap.test.ts`, `tests/insert-and-layout.test.ts`, `tests/linked-image.test.ts`,
  `tests/math.test.ts`, `tests/mathtype-roundtrip.test.ts`, `tests/metafile-render.test.ts`,
  `tests/new-cell-picture.test.ts`, `tests/no-break-hyphen.test.ts`, `tests/notes.test.ts`, `tests/numbering-defs.test.ts`,
  `tests/page-rel-v-from.test.ts`, `tests/para-frame-flow.test.ts`, `tests/para-mark-color.test.ts`,
  `tests/rels-id-quote-styles.test.ts`, `tests/resource-cleanup.test.ts`, `tests/run-vanish.test.ts`,
  `tests/scan-multiple-body.test.ts`, `tests/sdt.test.ts`, `tests/sections.test.ts`,
  `tests/shape-display.test.ts`,
  `tests/smartart-ole.test.ts`, `tests/style-link-bidi-defaults.test.ts`,
  `tests/svg-picture.test.ts`, `tests/table-formula-field.test.ts`,
  `tests/table-grid-reconcile.test.ts`, `tests/text-patch.test.ts`, `tests/tiff-dims.test.ts`,
  `tests/verify16-p1p2.test.ts`, `tests/vml-shape-svg.test.ts`,
  `tests/vml-textbox.test.ts`, `tests/w14-text-outline.test.ts`,
  `tests/watermark-spec.test.ts`, `tests/zip-local-names.test.ts`: cases of ours beside upstream's,
  and expectations that a change above turns.
- `src/vendor/emf-converter/README.md`: names no upstream project, as the served licence notices quote it
  whole. Test: `tools/web-notices/tests/generator.test.mjs`.

### xlsx-engine

Upstream's reader in Rust: `apps/sheets/native/xlsx-engine`, there and here. Upstream runs it as a
program of its own on files; we call it with bytes in a browser worker, the desktop app and the
CLI. So its files are in memory (`src/glad/memory_files.rs`, named like `std::fs`), and a sheet is
read to its end at the first question (feature `single-thread`, on by default). The tests of ours
are `src/glad/*_tests.rs`; "reader tests" below means `src/glad/reader_tests.rs`.

- `src/main.rs`, `src/protocol.rs`, `.cargo/config.toml`: left out, as nothing here runs a program.
- `src/workbook.rs`, `src/worksheet.rs`, `src/types.rs`: the cell and the place a workbook was saved at
  (`src/glad/saved_view.rs`), its first window's sheet, and the sheets that hide zeros; `src/visuals.rs`, `src/visuals/charts.rs`:
  high-low lines, up-down bars, error bars, all of a trendline, the sizes of bubbles and which series
  the second value axis measures.
  Tests: reader tests, `src/glad/visuals_tests.rs`.
- `src/visuals.rs`, `src/visuals/styles.rs`: a cell style also carries its gradient fill
  (`src/glad/gradients.rs`, with its test).
- `src/worksheet.rs`, `src/types.rs`: the conditional formats of the extension list alone come after
  the sheet's own (`src/glad/cf_extension.rs`). Test: `src/glad/reader_tests.rs`.
- `src/recalc.rs`: left out for `src/glad/recalc.rs`, as upstream's needs IronCalc 0.9 and ours is the
  patched 0.7.1 in `packages/xlsx-wasm/vendor`. Goes when that is updated. Test:
  `src/glad/recalc_tests.rs`. The vendored importer preserves literal line breaks in table titles
  (`ironcalc/src/import/tables.rs`). The lexer and parser match multiline references
  (`ironcalc_base/src/expressions/lexer/structured_references.rs`, `parser/mod.rs`).
  Tests: `multiline_table_total_after_edit`, `multiline_table_column`.
- Vendored `ironcalc/src/import/{workbook,worksheets,mod}.rs` pass the date system to
  `ironcalc_base/src/{types,new_empty}.rs`. `src/glad/recalc.rs` scopes it to one calculation.
  `ironcalc_base/src/constants.rs`, `formatter/{dates,format}.rs` and `functions/date_and_time.rs`
  handle Excel's January zero, leap day, weekdays and YEARFRAC anniversary.
  Tests in `src/glad/recalc_tests.rs` include `workbook_date_system` and `excel_serial_dates`;
  `test/test_date_and_time.rs` expects Excel's numbers before March 1900.
- Vendored `ironcalc/src/import/worksheets.rs` and `ironcalc_base/src/{types,new_empty,functions/subtotal}.rs`
  distinguish active sheet filters and hidden rows. In `ironcalc_base/src`, `expressions/parser/{stringify,move_formula,tests/test_stringify,tests/test_move_formula}.rs`
  preserve grouping. `cast.rs`, `functions/{logical,gladoffice/excel,lookup_and_reference}.rs` and
  `functions/statistical/{count_and_average,devsq,standard_dev,variance,if_ifs}.rs` handle direct
  text, signed OFFSET and held array criteria. Tests in `test/{test_fn_or_xor,test_gladoffice_functions}.rs`
  and `src/glad/recalc_tests.rs`.
- Vendored `ironcalc_base/src/functions/gladoffice/{statistics,everyday}.rs` add scalar Excel
  functions tested in `test/test_everyday_excel.rs`. XMATCH uses the linear search in `functions/xlookup.rs`.
- Vendored `ironcalc_base/src/functions/gladoffice/{statistics,excel}.rs` evaluate FIXED and DOLLAR
  with ROUND’s decimal helper and the grid’s en-US grouping and currency conventions.
- Vendored `ironcalc_base/src`: `expressions/parser/mod.rs` and `model.rs` leave unions
  uncomputed and propagate deleted endpoints. Under `functions/`, `mod.rs`, `mathematical.rs`,
  `statistical/if_ifs.rs`, `date_and_time.rs`, `text.rs`, `gladoffice.rs`, `gladoffice/excel.rs`
  and `gladoffice/statistics.rs` correct criteria ranges, decimal rounding, month offsets,
  spaces and character codes. Tests in `test/test_gladoffice_functions.rs`.
- Vendored `ironcalc_base/src` (see `packages/xlsx-wasm/vendor/README.md`): `expressions/parser`
  keeps holiday ranges, flags 3D spans and preserves legacy spelling. `new_empty.rs`, `utils.rs`,
  `model.rs`, `functions/information.rs` and `functions/lookup_and_reference.rs` resolve names at
  the caller and skip blank LOOKUP keys. `functions/gladoffice.rs`, `gladoffice/statistics.rs`
  and `functions/statistical` handle legacy functions and probability tails.
  Tests: `excel_*` in `test/test_gladoffice_functions.rs`.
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
- `src/workbook.rs`, `src/worksheet.rs`: a rich run in a pronunciation guide stays out
  of the cell and its formula inputs, also in the vendored IronCalc importer
  (`packages/cli/tests/xlsx-phonetic.test.ts`).
- `src/workbook.rs`: skip extension properties when reading the workbook date system
  (`packages/cli/tests/xlsx-recalculation.test.ts`). A shared string is cut to Excel's limit and its runs spell its text
  (`src/glad/shared_text.rs`); only the names the save cannot copy block a sheet's copy. Reader tests.
- `src/worksheet.rs`, `src/table_styles.rs`, `src/lib.rs`, `src/types.rs`: what stands inside the
  sheet's `<autoFilter>` and a table's, for the criteria the grid has no form for (`file-criteria.ts` in the editor);
  an empty one of a table is told from none, as such a table shows no buttons. Which columns of a
  table are calculated, for the rows inserted into it (`calculated-columns.ts`). Reader tests.
- `src/visuals.rs`, `src/workbook.rs`, `src/worksheet.rs`, `src/types.rs`, `src/lib.rs`: the scan of a
  sheet also says its last row element (`src/glad/hidden_rows.rs`), so hidden rows below a large declared
  area are read. Reader tests; `apps/sheets/tests/hidden-tail-live.test.ts`.
- `src/worksheet.rs`: page breaks of a saved custom view are not the sheet's; an empty logical value is
  none; ISO dates; the average rules' attributes; `#`, `@` and LET names as Excel shows them
  (`src/glad/display_forms.rs`). Reader tests.
- `src/visuals.rs`, `src/visuals/charts.rs`, `src/visuals/drawing.rs`, `src/visuals/styles.rs`: linked
  pictures, a chart's data table and trendline labels (`src/glad/visuals.rs`), "Justify distributed",
  the year of number format 22, escapes in notes; a thread comes beside its note, not in its place, as the
  save knows it by the note. Tests: `src/glad/visuals_tests.rs`, reader tests.
- `src/visuals.rs`, `src/visuals/drawing.rs`: an anchor says itself, one-cell and absolute ones too,
  that its object does not size with the cells (upstream's own `edit_as` is the object's, of a two-cell
  anchor alone). Test: `src/visuals/tests.rs`,
  `an_anchor_says_when_its_object_does_not_size_with_the_cells`.
- `src/visuals/drawing.rs`: the decorative mark, and a group's text for its parts
  (`src/glad/visuals.rs`). Test: `src/visuals/tests.rs`.
- `src/workbook.rs`, `src/types.rs`, `src/lib.rs`: whether the workbook calculates its circular
  formulas over and over (`calcPr`, `iterate`). Test: `src/tests.rs`.
- `src/convert.rs`, `src/spreadsheetml.rs`, `src/xlsx_package.rs`: pass the binary workbook's date
  system to the shared writer. Test: `binary_workbooks_keep_the_1904_epoch`.
- `src/worksheet.rs`, `src/convert.rs`: formula text and the text of a converted cell carry
  `_xHHHH_` escapes. Tests: `src/tests.rs`, `src/glad/convert_tests.rs`.
- `src/convert.rs`: the readers and formulas of `src/glad/convert.rs` (array formulas, more of
  OpenFormula, no dense ranges for .xlsx and .xlsb) and durations. Test: `src/glad/convert_tests.rs`.
- `src/xlsx_package.rs`, `src/ods_layout.rs`: a duration's number format, and the cell styles without
  which the formula engine refuses the file. Tests: `src/glad/convert_tests.rs`,
  `src/glad/recalc_tests.rs`.
- `Cargo.toml`, `Cargo.lock`: our formula engine, `cfb` for the array formulas of an .xls, and
  `iana-time-zone` for the computer's time zone.
- `src/tests.rs`, `src/visuals/tests.rs`: shared text, files in memory, and the results above that
  differ from upstream's.
