<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pptx-artboard

The bridge between PowerPoint files and the Slides editor's model (`@gladoffice/artboard`):
import a pptx into an artboard document with an import report, export one to a new pptx,
and save edits onto the original package so unknown parts survive. Built on
`@gladoffice/pptx-engine` and `@gladoffice/pptx-render`; Svelte-free and loaded on demand,
never in the initial bundle (`node tools/check-web-build.mjs`). The
editor UI is `packages/artboard`; slide ops for AI and the CLI are `@gladoffice/pptx-ops`.

## API

Exports `.`, `./import`, `./open`, `./save-host` (the worker's side of a save), `./shape-ids`, `./chart`,
`./embedded-fonts`, `./preset-player`, `./model3d`, `./model3d-camera`:

- `importPptx` (`ImportReport`), `exportPptx` (`ExportNotice`), `savePptxOnto`; `saverOnto`: the
  saves of one open deck, each onto the file as it was opened.
- `importPptxOffThread(bytes, { name, progress, signal })` (`./open`, which is small) opens a
  deck in a module worker; where none can run, it loads the package and opens it on the page. The editor keeps its original PPTX bytes for
  in-place saves and sends a copy to the worker. The worker reports progress after
  each slide, transfers the decoded font buffers and draws TIFF pictures with
  OffscreenCanvas. Metafiles (EMF, WMF) are drawn on the page once the deck is back,
  with the page's fonts; one the converter cannot draw is reported as lost.
- `compatReasons`: what Slides cannot edit yet in a deck (one reason per predicate).
- `chartModel`, `chartToSvg`, `chartData` (`./chart`): editable charts, laid out by pptx-render.
- `decodeEmbeddedFont` (`./embedded-fonts`): EOT/MTX fonts embedded in a deck.
- `presetMotion` (`./preset-player`): the keyframes of a PowerPoint animation preset, for the show and the exports.
- `./model3d`, `./model3d-camera`: re-exports of `@gladoffice/scene3d-core/am3d`.

## Layout

- `src/`: `import.ts`, `export.ts`, `save.ts`, and one module per element kind or part
  (tables, charts, media, transitions, comments, masters, themes, MTX decoding).
- `data/table-styles/`: Microsoft's built-in table style definitions and their licence.
- `scripts/generate-builtin-table-styles.mjs` writes `src/builtin-table-styles.generated.ts`
  from it; never edit the generated file by hand. `tests/`: round trips and fixtures.

## Test

`bun run --filter @gladoffice/pptx-artboard test` and
`bun run --filter @gladoffice/pptx-artboard typecheck`; E2E `e2e/web/slides-import.spec.ts`.
Regenerate: `node packages/pptx-artboard/scripts/generate-builtin-table-styles.mjs`.

## Spec

[docs/spec/pptx-mapping.md](../../docs/spec/pptx-mapping.md) (Module layout),
[docs/spec/pptx-embedded-fonts.md](../../docs/spec/pptx-embedded-fonts.md), [docs/spec/pptx-3d.md](../../docs/spec/pptx-3d.md).
