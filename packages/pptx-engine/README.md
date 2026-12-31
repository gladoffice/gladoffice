<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pptx-engine

The PowerPoint package engine: open a pptx (`PackageArchive`), parse slides, layouts,
masters, themes, charts, SmartArt, tables, notes, comments and animations into a typed
model, edit parts in place and write the package back, leaving unknown parts alone. It
does not lay out or draw (`@gladoffice/pptx-render`) and does not map to the Slides editor
model (`@gladoffice/pptx-artboard`); the op vocabulary is `@gladoffice/pptx-ops`.

## API

Exports `.` (`src/glad/index.ts`: upstream's `src/index.ts` with our additions) and light subpaths
for charts (`./chart-*`, `./chartex-build`), SmartArt (`./dgm-*`), animations (`./anim-*`) and single
rules (`./custgeom`, `./table-grid`, `./identity`, …; `package.json` lists them):

- `PackageArchive`, `PPTX_ZIP_LIMITS`, `assertZipWithinLimits` (`src/zip.ts`, over `zip-gate`).
- `scanSlide`, `parseTheme`, `resolveSchemeColor`, `listSlideLayouts`, `getSlideNotes`.
- `createBlankPptx` (`src/blank.ts`); `savePptxToFile` (Node only).

## Layout

- `src/`: upstream's modules, one per part or feature; `src/glad/`: ours, called from there.
- `src/vendor/mtx/`: MicroType Express decoder (MPL-2.0, see its `README.md` and `LICENSE`).
- `tests/`, `tests/fixtures/`: unit tests and sample decks (also used by E2E specs).

## Test

`bun run --filter @gladoffice/pptx-engine test` and
`bun run --filter @gladoffice/pptx-engine typecheck`.

## Rules

- Upstream GenOffice code (Apache-2.0): keep edits minimal and put GladOffice additions in
  `src/glad/` or in other packages ([UPSTREAM.md](../../UPSTREAM.md)). Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.

## Spec

[docs/spec/pptx-mapping.md](../../docs/spec/pptx-mapping.md) (path shorthand **E**) and
[docs/spec/parity/slides.md](../../docs/spec/parity/slides.md).
