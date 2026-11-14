<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-cad

The CAD drawing viewer: DXF (ASCII and binary) with our own parser and SVG renderer,
layers that can be hidden, zoom and pan; Save As SVG, PNG and PDF. It does not edit
drawings.

## Public API

- `.`: `mountEditor(container, context)` and `EXTENSIONS` (`dxf`); the viewer loads from
  there on use.
- `./parse`: a DXF file read into layers, paths and text labels, blocks expanded.
- `./svg`: a drawing as SVG (visible layers only), DOM-free.
- `./reader`: what the agent reads (`info`, `layers`, `texts`).

The CLI uses `./parse`, `./svg` and `./reader`.

## Layout

- `src/viewer.svelte.ts`, `src/CadView.svelte`, `src/CadActions.svelte`,
  `src/controller.svelte.ts`: the view and its state (zoom, pan, ground, layers).
- `src/parse-worker.ts`, `src/load-job.ts`, `src/load.ts`: reading the file off the page.
- `src/geometry.ts`, `src/groups.ts`, `src/mtext.ts`, `src/colors.ts`: parser helpers.
- `src/pdf.ts`, `src/png.ts`: Save As PDF (pdf-lib) and PNG, each loaded on its Save As.
- `src/i18n.ts`, `src/locales/`: dictionaries; `tests/`: parse, render, view, reader.

## Tests

- `bun run --filter @gladoffice/viewer-cad test` and `bun run --filter @gladoffice/viewer-cad typecheck`
- E2E: `e2e/web/viewer-cad.spec.ts`.

## Rules

- The PNG and PDF writers stay out of the first open (viewers.md, Budgets).
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (CAD drawing, Budgets).
